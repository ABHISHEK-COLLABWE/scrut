import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * The chunked intake: how a project bigger than Vercel's request-body cap
 * still reaches the scanner. The platform kills any single body over ~4.5 MB
 * (413 FUNCTION_PAYLOAD_TOO_LARGE) before app code runs, so the large-zip
 * path slices into per-request pieces stored as their OWN records (one small
 * storage write + one small metadata insert each — no re-writing of a growing
 * archive, which is what made the first version of this path slower than the
 * small one), and the SERVER reassembles with the same validations the
 * one-request POST applies.
 *
 * Units cover the shared constants; the route, the Convex functions behind it
 * and the uploader wiring follow the source-assertion style this suite family
 * uses.
 */
import {
  CHUNK_BODY_MB,
  CHUNK_SIZE_BYTES,
  chunkCount,
  configuredUploadMb,
  effectiveUploadMb,
  PLATFORM_BODY_MB,
} from "../apps/web/src/lib/upload-limit";

const route = readFileSync(
  new URL("../apps/web/src/app/api/scans/chunked/route.ts", import.meta.url),
  "utf8"
);
const uploader = readFileSync(
  new URL("../apps/web/src/components/DashboardUploader.tsx", import.meta.url),
  "utf8"
);
const singleRoute = readFileSync(
  new URL("../apps/web/src/app/api/scans/route.ts", import.meta.url),
  "utf8"
);
const pipelineFile = readFileSync(
  new URL("../apps/web/src/lib/pipeline/index.ts", import.meta.url),
  "utf8"
);
const chunksFn = readFileSync(
  new URL("../convex/functions/chunks.ts", import.meta.url),
  "utf8"
);
const scansFn = readFileSync(
  new URL("../convex/functions/scans.ts", import.meta.url),
  "utf8"
);
const schema = readFileSync(new URL("../convex/schema.ts", import.meta.url), "utf8");

describe("chunk constants", () => {
  it("chunks fit the platform body cap with headroom for multipart overhead", () => {
    expect(CHUNK_BODY_MB).toBeLessThan(PLATFORM_BODY_MB);
    expect(CHUNK_BODY_MB).toBeGreaterThan(2);
    expect(CHUNK_SIZE_BYTES).toBeGreaterThan(2 * 1024 * 1024);
    expect(CHUNK_SIZE_BYTES).toBeLessThanOrEqual(CHUNK_BODY_MB * 1024 * 1024);
  });

  it("the chunked total must NOT inherit the platform minimum", () => {
    // The whole reason chunks exist: individually small, collectively large.
    // A 500 MB configured ceiling must survive while the single-body route
    // still min()s down to 4.5.
    expect(configuredUploadMb(undefined)).toBe(500);
    expect(configuredUploadMb("500")).toBe(500);
    expect(effectiveUploadMb(500, true)).toBe(PLATFORM_BODY_MB);
  });

  it("chunkCount is the slice math both ends share", () => {
    expect(chunkCount(0)).toBe(0);
    expect(chunkCount(CHUNK_SIZE_BYTES)).toBe(1);
    expect(chunkCount(CHUNK_SIZE_BYTES + 1)).toBe(2);
    expect(chunkCount(25.5 * 1024 * 1024)).toBe(8);
  });
});

describe("chunked route wiring", () => {
  it("init mirrors the single-body start's gates before any row exists", () => {
    const idx = (s: string) => route.indexOf(s);
    // Edge guard, then sign-in, then the mirror row, then the day window —
    // and the row is created only after the token budget is paid.
    const order = [
      idx("arcjetGuard(req)"),
      idx("getOwnerId()"),
      idx("ensureUser()"),
      idx("countCompletedScans(ownerId"),
      idx("arcjetUserGuard(req"),
      // Admission is the insert itself: the daily gate rides createGated, so
      // parallel starts cannot all pass a separate count.
      idx("data.scans.createGated(fresh"),
    ];
    for (let i = 0; i < order.length; i++) expect(order[i]).toBeGreaterThan(-1);
    for (let i = 1; i < order.length; i++) {
      expect(order[i]).toBeGreaterThan(order[i - 1]);
    }
    expect(route).toContain("dailyLimit: FREE_SCANS_PER_DAY");
    // The row opens as "uploading" — chunks land only while it says so.
    expect(route).toContain('status: "uploading",');
  });

  it("one in-flight upload owned the account — and a new start now cancels the old one", () => {
    // last-wins: a killed tab left an INVISIBLE uploading row that locked new
    // starts out for its staleness window (and the seat never showed why).
    // The redesign has no resume contract left, so init sweeps the old row
    // and its slice records go with it.
    expect(route).toContain("data.scans.findUploading(ownerId)");
    expect(route).not.toContain("upload_in_progress");
    const findInflight = route.indexOf("data.scans.findUploading(ownerId)");
    const sweepDelete = route.indexOf("data.scans.deleteOne(inflight.id, ownerId)", findInflight);
    expect(sweepDelete).toBeGreaterThan(findInflight);
    // No staleness window between them: the sweep is unconditional.
    expect(route.slice(findInflight, sweepDelete)).not.toContain("Date.now()");
  });

  it("each chunk is its own small write — never a re-write of the archive", () => {
    // The speed contract: the old append design re-read + re-wrote the whole
    // buffer per chunk (~224 MB of cross-region traffic for a 25 MB zip).
    // Slice bytes go to _storage, metadata to its own scan_chunks row.
    expect(route).toContain("data.chunks.put(part)");
    expect(route).toContain("data.chunks.add({");
    expect(route).not.toContain("Buffer.concat([Buffer.from(scan.archive");
    expect(route).not.toContain("archive: assembled");
  });

  it("chunks land only on their owner's uploading row, bounded and idempotent", () => {
    // Someone else's upload must read as nonexistent — the IDOR contract the
    // report page already holds. Junk seqs are refused before their bytes
    // count; the slice-COUNT bound (not a running sum) caps the total.
    expect(route).toContain("scan.ownerId !== ownerId");
    expect(route).toContain('scan.status !== "uploading"');
    expect(route).toContain("seqRaw >= MAX_SEQ");
    expect(route).toContain("file.size > CHUNK_SIZE_BYTES");
  });

  it("one round trip of writing per slice — the per-chunk counter is retired", () => {
    // Measured: the intake ceiling's running counter forced a second serial
    // round trip into every slice POST the client was waiting on. Its only
    // consumer was the sum check, which enforced nothing MAX_SEQ (a full
    // slice count × slice size ≤ the ceiling, by the ceil() math) doesn't
    // already — so the route writes the slice and answers.
    expect(route).not.toContain("archiveBytes: { increment");
    expect(route).not.toContain("(scan.archiveBytes ?? 0) + file.size");
    // The intake read carries ownership and status only.
    expect(route).toContain("const scan = await data.scans.get(scanId);");
    // The one write that remains is the slice itself.
    const insert = route.indexOf("await data.chunks.add({");
    const answer = route.indexOf("NextResponse.json({ ok: true, landed: seqRaw })", insert);
    expect(answer).toBeGreaterThan(-1);
    expect(route.slice(insert, answer)).not.toContain("data.scans.update");
  });

  it("a re-delivered slice is a no-op, not corruption", () => {
    // The by_scan_seq lookup decides inside one mutation: if the slice
    // already landed, its duplicate bytes are collected and the route answers
    // ok without touching the row. Convex has no unique constraint to lean
    // on — the serializable mutation IS the guard.
    expect(route).toContain('if (landed === "duplicate") return NextResponse.json({ ok: true, duplicate: true });');
    // A slice that lost the last-wins race against a newer init is refused.
    expect(route).toContain('if (landed === "rejected")');
    expect(chunksFn).toContain('withIndex("by_scan_seq"');
    expect(chunksFn).toContain("if (existing) {");
    expect(chunksFn).toContain('status: "duplicate" as const');
  });

  it("finalize validates like the single-body POST before queueing", () => {
    const magic = route.lastIndexOf("if (head[0] !== ZIP_MAGIC[0]");
    const preflight = route.lastIndexOf("await preflightZipFile(zipPath)");
    const queued = route.lastIndexOf("await data.chunks.finalize(scanId, archiveSize);");
    const pipeline = route.lastIndexOf("await processScanJob(");
    expect(magic).toBeGreaterThan(-1);
    expect(preflight).toBeGreaterThan(magic);
    expect(queued).toBeGreaterThan(preflight);
    // Only the finalize that actually moved uploading → queued starts a
    // pipeline; the loser answers like an idempotent retry.
    expect(route).toContain("if (!finalized.ok) {");
    // The pipeline fires after the response — queued at click, scanned to 300s.
    expect(pipeline).toBeGreaterThan(queued);
    // The validated archive travels by PATH: the pipeline reads the same file
    // finalize streamed and validated, never re-downloading the slices.
    expect(route).toContain("processScanJob({ scanId, archivePath: zipPath })");
    expect(route).toContain("UnsafeArchiveError");
    expect(route).toContain("Archive too large (max ${MAX_UPLOAD_MB} MB).");
    // The loser of a finalize race collects its own assembled copy.
    const loser = route.slice(route.indexOf("if (!finalized.ok) {"));
    expect(loser).toContain("await discardZip();");
  });

  it("assembly streams each slice to disk — never twice the archive in RAM", () => {
    expect(route).toContain("data.chunks.listWithUrls(scanId)");
    expect(route).toContain("const zipPath = await scratchArchivePath(scanId);");
    expect(route).toContain("createWriteStream(zipPath)");
    expect(route).toContain("await streamPipeline(");
    expect(route).toContain("{ end: false }");
    expect(route).not.toContain("Buffer.concat(parts");
    expect(route).not.toContain("Promise.all(\n    chunks.map");
    // A missing middle slice is a restart, not a corrupt zip.
    expect(route).toContain("c.seq !== i");
    expect(route).toContain("c.size !== CHUNK_SIZE_BYTES");
    // Running total is checked while streaming, not only after the fact.
    expect(route).toContain("received > MAX_BYTES");
    // Transfers keep the uploader's three-wide window; only the bytes are
    // local, so assembly does not serialize the round trips.
    expect(route).toContain("const WINDOW = 3;");
    // Scratch paths are unique per invocation, so two finalizes never write
    // the same file.
    expect(pipelineFile).toContain("${scanId}-${randomUUID()}.zip");
  });

  it("atomic rejects clean up the abandoned row; stray slices never outlive it", () => {
    // A rejected finalize must not leave an amber "uploading" ghost in the
    // rail: invalid zips delete their row before answering, and the row's
    // delete sweeps its slice records with it. The pipeline collects whatever
    // slices remain on the success side.
    expect(route.match(/await dropUpload\(\)/g)?.length).toBeGreaterThanOrEqual(6);
    // Finalize never collects slice rows anywhere: on a re-finalize they are
    // the row's live storage (the pipeline reads them), on reject the row
    // delete sweeps them, and on failure the pipeline's cleanup collects them.
    expect(route).not.toContain("data.chunks.removeByScan");
    // Convex has no ON DELETE CASCADE — the scan mutations do the sweeping.
    const sweepStart = scansFn.indexOf("async function deleteChildren");
    const sweepEnd = scansFn.indexOf("export const deleteOne", sweepStart);
    expect(sweepStart).toBeGreaterThan(-1);
    expect(sweepEnd).toBeGreaterThan(sweepStart);
    const sweep = scansFn.slice(sweepStart, sweepEnd);
    expect(sweep).toContain('"scan_chunks"');
    expect(sweep).toContain("await ctx.storage.delete(chunk.storageId)");
    // Both row-deleting mutations go through it: the single delete (report,
    // upload sweep) and the supersede purge. The hourly reaper in
    // _health.ts#reap cleans an abandoned upload's slices itself.
    expect(scansFn.match(/deleteChildren\(ctx, id\)/g)?.length).toBe(2);
  });

  it("chunked archives are never stored as a row blob — slices are the storage of record", () => {
    // The travel-once contract: finalize validates the assembled archive on
    // disk but records only its size, so the ~31 MB blob write (and the
    // pipeline's re-read of it) are gone from every scan.
    expect(route).toContain("await data.chunks.finalize(scanId, archiveSize);");
    expect(route).not.toContain("data: { archive, archiveBytes");
    // The idempotent branch answers, it does not collect.
    expect(route).not.toContain("chunks.list(scanId)");

    // The pipeline materializes from slice records and re-checks contiguity.
    expect(pipelineFile).toContain("data.chunks.listWithUrls(scanId)");
    expect(pipelineFile).toContain("concatBytes(parts)");
    // The slice query keys on the scan's FK field (scanId) through
    // by_scan_seq — never on a slice's own id. A `q.eq(\"id\", scanId)`
    // lookup compiles, matches nothing, and fails every large upload as
    // "no uploaded archive to scan"; types cannot see this.
    expect(chunksFn).toMatch(/withIndex\("by_scan_seq", \(q\) => q\.eq\("scanId", scanId\)\)/);
    expect(chunksFn).not.toMatch(/scan_chunks[\s\S]{0,200}?q\.eq\("id"/);
    // Slices rank ahead of Convex storage and object storage.
    const slice = pipelineFile.indexOf("sliceArchive");
    const blob = pipelineFile.indexOf("scan.archiveStorageId");
    const object = pipelineFile.indexOf("await getArchive(scan.archiveKey)");
    expect(slice).toBeGreaterThan(-1);
    expect(slice).toBeLessThan(blob);
    expect(blob).toBeLessThan(object);
    // And the run's cleanup collects them, success or failure.
    expect(pipelineFile).toContain("await data.chunks.removeByScan(scanId)");
    expect(pipelineFile).toContain("await data.scans.clearArchive(scanId)");
  });

  it("uses the raw configured ceiling, not the platform-min one", () => {
    expect(route).toContain("configuredUploadMb");
    expect(route).not.toContain("effectiveUploadMb");
  });
});

describe("uploader wiring", () => {
  it("only large files take the chunked path; small ones keep the one-request flow", () => {
    expect(uploader).toContain('import { CHUNK_SIZE_BYTES } from "@/lib/upload-limit"');
    expect(uploader).toContain("file.size > CHUNK_SIZE_BYTES");
    // The original door still exists, untouched, for small archives.
    expect(uploader).toContain('body.append("file", file)');
    expect(uploader).toContain('fetch("/api/scans"');
  });

  it("walks init → parallel slices → finalize, and only then navigates", () => {
    const idx = (s: string) => uploader.indexOf(s);
    const order = [
      idx("?step=init"),
      idx("?step=chunk"),
      idx("?step=finalize"),
      idx("router.push(`/scan/${scanId}`)"),
    ];
    for (let i = 0; i < order.length; i++) expect(order[i]).toBeGreaterThan(-1);
    for (let i = 1; i < order.length; i++) expect(order[i]).toBeGreaterThan(order[i - 1]);
  });

  it("three slices travel at once — speed is the point of this redesign", () => {
    expect(uploader).toContain("Math.min(3, count)");
    expect(uploader).toContain("nextSeq++");
    expect(uploader).toContain('body.append("seq"');
    // Retries are dup-safe server-side, so the client leans on them.
    expect(uploader).toContain("attempt <= 3");
  });

  it("shows real upload progress instead of a frozen Starting…", () => {
    expect(uploader).toContain("setPct(");
    expect(uploader).toContain("Uploading ${pct}%");
  });
});

describe("single-body route untouched", () => {
  it("still caps itself to what the platform accepts — now honestly here", () => {
    expect(singleRoute).toContain("effectiveUploadMb(");
    expect(singleRoute).toContain("(max ${MAX_UPLOAD_MB} MB)");
  });
});

describe("chunked storage shape", () => {
  it("slices are their own table keyed by (scan, position) with bytes in _storage", () => {
    // Convex cannot enforce uniqueness; by_scan_seq is the ordering and
    // idempotency key, and the mutation's lookup is the uniqueness guarantee.
    expect(schema).toContain("scan_chunks: defineTable({");
    expect(schema).toContain('storageId: v.id("_storage")');
    expect(schema).toContain('.index("by_scan_seq", ["scanId", "seq"])');
    // The metadata row references the scan by its legacy string id, not a
    // relation — deleting a scan sweeps its chunks in deleteChildren.
    expect(schema).toMatch(/scanId: v\.string\(\), \/\/ Scan\.id/);
  });
});
