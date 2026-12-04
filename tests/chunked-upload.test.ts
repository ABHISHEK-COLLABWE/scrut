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
  SLICE_ATTEMPTS,
  chunkCount,
  configuredUploadMb,
  effectiveUploadMb,
  uploadWorkers,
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
const healthFn = readFileSync(
  new URL("../convex/functions/_health.ts", import.meta.url),
  "utf8"
);
const crons = readFileSync(new URL("../convex/crons.ts", import.meta.url), "utf8");
const dbLayer = readFileSync(
  new URL("../packages/db/src/convex/index.ts", import.meta.url),
  "utf8"
);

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

  it("direct upload widens the lanes only for large archives", () => {
    // The multipart fallback holds one 3.5 MB server buffer per lane; do not
    // multiply that. Direct storage only carries bytes out of the browser.
    expect(uploadWorkers(5 * 1024 * 1024, false)).toBe(3);
    expect(uploadWorkers(5 * 1024 * 1024, true)).toBe(3);
    expect(uploadWorkers(16 * 1024 * 1024, true)).toBe(4);
    expect(uploadWorkers(64 * 1024 * 1024, true)).toBe(6);
    expect(uploadWorkers(64 * 1024 * 1024, false)).toBe(3);
  });
});

describe("chunked route wiring", () => {
  it("init mirrors the single-body start's gates before any row exists", () => {
    // Scoped to init's own body: the file's other handlers use the same calls,
    // and a first-match search across the whole route is not an order check.
    const body = route.slice(
      route.indexOf("async function init("),
      route.indexOf("async function chunk(")
    );
    const idx = (s: string) => body.indexOf(s);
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
    expect(route).toContain(
      "dailyLimit: PAYWALL_ENABLED && !unlimited ? FREE_SCANS_PER_DAY : Number.MAX_SAFE_INTEGER"
    );
    expect(route).toContain("activeLimit: 1");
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

  it("direct upload removes the second network crossing of every slice", () => {
    // Browser PUTs to storage; only the object id comes back through the
    // function. The multipart branch stays as the compatibility fallback.
    expect(route).toContain('if (step === "url")');
    expect(route).toContain("data.chunks.uploadUrl()");
    expect(route).toContain("data.chunks.claim({");
    // The env switch is enforced server-side too, not only advertised to the
    // client in init; an old/malicious client cannot opt back into direct.
    expect(route).toContain('process.env.CHUNK_DIRECT_UPLOAD === "0"');
    expect(route).toContain("claimDirect(req, scanId)");
    expect(route).toContain("data.chunks.put(part)");
    expect(chunksFn).toContain("ctx.storage.getMetadata(a.storageId)");
    expect(chunksFn).toContain("meta.size !== a.size");
    expect(dbLayer).toContain("async claim(input:");
    expect(uploader).toContain("sendDirectSlice");
    expect(uploader).toContain("?step=url");
    expect(uploader).toContain("initData.directUpload === true");
    expect(uploader).toContain("uploadWorkers(whole.size, direct)");
    // If storage CORS/preflight refuses the PUT, one slice switches the rest
    // of the upload to the multipart route instead of losing the archive.
    expect(uploader).toContain('return "fallback"');
    expect(uploader).toContain("direct = false");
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

  it("finalize validates metadata, enqueues once, and leaves archive work to the worker", () => {
    // The request commits the queue transition; it does not parse the whole
    // zip. A 500 MB download/assembly inside this 300s function was the
    // production failure mode this split removes.
    const bytes = route.lastIndexOf("const archiveBytes = chunks.reduce");
    const queued = route.lastIndexOf("await data.chunks.finalize(scanId, archiveBytes);");
    expect(bytes).toBeGreaterThan(-1);
    expect(queued).toBeGreaterThan(bytes);
    expect(route).toContain("if (!finalized.ok) {");
    // Dispatch is queue-aware: local dev may claim it inline, production
    // returns immediately and the worker claims it.
    expect(route).toContain("dispatchInlineScan(scanId");
    expect(route).not.toContain("processScanJob(");
    expect(route).not.toContain("preflightZipFile");
    expect(route).not.toContain("createWriteStream");
    expect(route).not.toContain("UnsafeArchiveError");
    expect(route).toContain("Archive too large (max ${MAX_UPLOAD_MB} MB).");
    // Archive validation lives where the bytes are actually read.
    expect(pipelineFile).toContain("preflightZipFile(destination)");
    expect(pipelineFile).toContain("assembleSlices(scanId, sliceRows, assembled, signal)");
  });

  it("assembly streams each slice to disk — never twice the archive in RAM", () => {
    expect(pipelineFile).toContain("data.chunks.listWithUrls(scanId)");
    expect(pipelineFile).toContain("const assembled = join(WORK_DIR");
    expect(pipelineFile).toContain("createWriteStream(destination)");
    expect(pipelineFile).toContain("await streamPipeline(");
    expect(pipelineFile).toContain("{ end: false }");
    expect(pipelineFile).not.toContain("Buffer.concat(parts");
    expect(pipelineFile).not.toContain("concatBytes(parts)");
    // A missing middle slice is a restart, not a corrupt zip.
    expect(route).toContain("c.seq !== i");
    expect(route).toContain("c.size !== CHUNK_SIZE_BYTES");
    // Running total is checked while streaming, not only after the fact.
    expect(pipelineFile).toContain("received > MAX_ARCHIVE_BYTES");
    // Downloads keep a six-wide window; only the bytes are local, so
    // assembly does not serialize behind the slowest of every three.
    expect(pipelineFile).toContain("const WINDOW = 6;");
    // Scratch paths are unique per worker attempt, so retries never write to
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
    // upload sweep) and the supersede purge. The reaper in _health.ts#reap
    // collects an abandoned upload's slices itself.
    expect(scansFn.match(/deleteChildren\(ctx, id\)/g)?.length).toBe(2);
  });

  it("chunked archives are never stored as a row blob — slices are the storage of record", () => {
    // The travel-once contract: finalize validates the assembled archive on
    // disk but records only its size, so the ~31 MB blob write (and the
    // pipeline's re-read of it) are gone from every scan.
    expect(route).toContain("await data.chunks.finalize(scanId, archiveBytes);");
    expect(route).not.toContain("data: { archive, archiveBytes");
    // The idempotent branch answers, it does not collect.
    expect(route).not.toContain("chunks.list(scanId)");

    // The pipeline materializes from slice records and re-checks contiguity.
    expect(pipelineFile).toContain("data.chunks.listWithUrls(scanId)");
    expect(pipelineFile).toContain("assembleSlices");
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
    expect(uploader).toContain(
      'import { CHUNK_SIZE_BYTES, SLICE_ATTEMPTS, uploadWorkers } from "@/lib/upload-limit"'
    );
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

  it("slices travel in parallel, with adaptive lanes — speed is the point", () => {
    expect(uploader).toContain("Math.min(uploadWorkers(whole.size, direct), count)");
    expect(uploader).toContain("Array.from({ length: workers }");
    expect(uploader).toContain("nextSeq++");
    expect(uploader).toContain('body.append("seq"');
    // Retries are dup-safe server-side, so the client leans on them — and it
    // has to lean hard: a 3.5 MB slice on a link that is degrading under the
    // transfer fails attempts that would succeed seconds later. Three attempts
    // spaced 300 ms apart spent the whole budget on the first hiccup, and the
    // upload died mid-file.
    expect(SLICE_ATTEMPTS).toBeGreaterThanOrEqual(5);
    expect(uploader).toContain("attempt <= SLICE_ATTEMPTS");
    // Backoff grows with the attempt instead of staying in the same second.
    expect(uploader).toContain("400 * 2 ** (attempt - 1)");
  });

  it("shows real upload progress instead of a frozen Starting…", () => {
    expect(uploader).toContain("setPct(");
    expect(uploader).toContain("Uploading ${pct}%");
  });
});

describe("a stalled upload ends honestly", () => {
  // The production failure this set exists for: a 37 MB archive whose link
  // degraded mid-transfer, so two slices never arrived and the uploader gave
  // up. The row stayed "uploading", the dashboard card kept saying
  // "Uploading… the scan starts as soon as the transfer completes", and the
  // report page streamed nothing until the platform cut the connection at 300s
  // — over and over. Nothing was wrong with the scanner; the dead transfer had
  // no ending, so it looked like a scan that refused to start.
  it("finalize is always attempted — a lost response is not a lost slice", () => {
    // The production failure: all 11 slices of a 37 MB archive landed, but one
    // slice's RESPONSE never reached the browser, a worker gave up, and the old
    // `if (dead) return;` skipped finalize. The server had the whole file and
    // nothing ever asked it to start.
    //
    // Asserted on the span, not the file: a worker loop still needs its own
    // early return, and that one is correct. What must never exist again is an
    // exit between the last worker finishing and the finalize call.
    const drive = uploader.slice(
      uploader.indexOf("await Promise.all(Array.from({ length: workers }"),
      uploader.indexOf("?step=finalize")
    );
    expect(drive).not.toBe("");
    expect(drive).not.toContain("return");
    expect(drive).not.toContain("dead");
    const idx = (s: string) => uploader.indexOf(s);
    expect(idx("?step=chunk")).toBeLessThan(idx("?step=finalize"));
    // Only a server-side refusal retires the row, and it happens after the
    // finalize attempt — never before it.
    expect(idx("?step=finalize")).toBeLessThan(idx("await retire()"));
    expect(uploader).toContain("const retire = ()");
    expect(uploader).toContain('if (!finRes.ok || !finData?.ok)');
    // A rescue clears the worker's stale error before navigating.
    expect(uploader).toContain("setError(null);");
  });

  it("the uploader retires its row when the server agrees it is dead", () => {
    expect(route).toContain('if (step === "abort") return abort(req)');
    const abortStart = route.indexOf("async function abort(");
    expect(abortStart).toBeGreaterThan(-1);
    expect(route.indexOf("data.scans.deleteOne(scanId, ownerId)", abortStart)).toBeGreaterThan(
      abortStart
    );
    // And an abort can never kill a live scan: the mutation refuses a row that
    // already moved past uploading.
    expect(scansFn).toContain('if (row.status === "queued" || row.status === "running")');
  });

  it("every exhausted slice explains itself", () => {
    // A worker that returned false without a word let the upload limp into
    // finalize with a hole in it, and the user read "pieces are missing" for a
    // transfer they never saw fail.
    expect(uploader.match(/giveUp\(\)/g)?.length).toBeGreaterThanOrEqual(2);
    expect(uploader).not.toContain("return false; // attempts exhausted");
  });

  it("finalize calls a dead row a success only when a race owns it", () => {
    const block = route.slice(route.indexOf("if (!finalized.ok) {"));
    expect(block).toContain('finalized.reason === "not-uploading"');
    // Any other reason (gap/empty/missing) rejects and retires the row — the
    // old `return ok` sent the user to a scan that could never run.
    expect(block.indexOf("await dropUpload();")).toBeLessThan(block.indexOf("const dayStart"));
    expect(block).toContain("Pieces of the upload are missing");
  });

  it("slice writes serialize: three heartbeats on one row are a conflict", () => {
    // Each accepted slice patches the SCAN row (its heartbeat). With
    // `skipQueue` the three parallel writes race, and Convex answers a racing
    // write with a ConcurrentApiConflict throw — a 500 that costs the client a
    // 3.5 MB re-upload.
    const add = dbLayer.slice(dbLayer.indexOf("async add(input: {"));
    expect(add.slice(0, 1400)).not.toContain("skipQueue: true");
    expect(chunksFn).toContain("await ctx.db.patch(scan._id, { updatedAt: now })");
  });

  it("the reaper fails an abandoned upload instead of erasing it", () => {
    const reap = healthFn.slice(
      healthFn.indexOf("export const reap"),
      healthFn.indexOf("export const pruneEvents")
    );
    expect(reap).toContain('staleBatch(ctx, "uploading", cutoff)');
    expect(reap).not.toContain("await ctx.db.delete(doc._id)");
    expect(reap).toContain("CANNED_UPLOAD");
    expect(healthFn).toContain("the upload never finished");
    // The slices still go: an abandoned intake is not storage anyone reads.
    expect(reap).toContain("await collectChunks(ctx, doc.id)");
  });

  it("the sweep runs on a five-minute clock", () => {
    // Staleness is ten minutes; an hourly clock left a dead upload reading as
    // "starting" for up to seventy minutes — the length of the silence was the
    // bug, not the rule.
    expect(crons).toContain('crons.interval("reap-stale-scans", { seconds: 60 * 5 }');
    expect(crons).not.toContain("{ seconds: 60 * 60 }");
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
