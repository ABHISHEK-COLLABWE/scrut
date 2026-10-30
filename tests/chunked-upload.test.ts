import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * The chunked intake: how a project bigger than Vercel's request-body cap
 * still reaches the scanner. The platform kills any single body over ~4.5 MB
 * (413 FUNCTION_PAYLOAD_TOO_LARGE) before app code runs, so the large-zip
 * path slices into per-request pieces stored as their OWN rows (one small
 * INSERT each — no re-writing of a growing archive, which is what made the
 * first version of this path slower than the small one), and the SERVER
 * reassembles with the same validations the one-request POST applies.
 *
 * Units cover the shared constants; the route and uploader wiring follow the
 * source-assertion style this suite family uses.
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
const schema = readFileSync(
  new URL("../packages/db/prisma/schema.prisma", import.meta.url),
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
});

describe("chunked route wiring", () => {
  it("init mirrors the single-body start's gates before any row exists", () => {
    const idx = (s: string) => route.indexOf(s);
    expect(route).toContain("arcjetGuard(req)");
    // Edge guard, then sign-in, then the mirror row, then the day window —
    // and the row is created only after the token budget is paid.
    const order = [
      idx("arcjetGuard(req)"),
      idx("getOwnerId()"),
      idx("ensureUser()"),
      idx("countCompletedScans(ownerId"),
      idx("arcjetUserGuard(req"),
      // The comma matters: it matches the create's data block, not the
      // findFirst that checks for an in-flight upload before paying.
      idx('status: "uploading",'),
    ];
    for (let i = 1; i < order.length; i++) {
      expect(order[i]).toBeGreaterThan(order[i - 1]);
    }
  });

  it("one in-flight upload owned the account — and a new start now cancels the old one", () => {
    // last-wins: a killed tab left an INVISIBLE uploading row that locked new
    // starts out for its staleness window (and the seat never showed why).
    // The redesign has no resume contract left, so init sweeps the old row
    // and its slice rows cascade with it.
    expect(route).toContain('findFirst({\n    where: { ownerId, status: "uploading" }');
    expect(route).not.toContain("upload_in_progress");
    const findInflight = route.indexOf('findFirst({\n    where: { ownerId, status: "uploading" }');
    const sweepDelete = route.indexOf("prisma.scan.delete({ where: { id: inflight.id } })", findInflight);
    expect(sweepDelete).toBeGreaterThan(findInflight);
    // No staleness window between them: the sweep is unconditional.
    expect(route.slice(findInflight, sweepDelete)).not.toContain("Date.now()");
  });

  it("each chunk is its own small INSERT — never a re-write of the archive", () => {
    // The speed contract: the old append design re-read + re-wrote the whole
    // buffer per chunk (~224 MB of cross-region traffic for a 25 MB zip).
    expect(route).toContain("prisma.scanChunk.create");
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
    // cross-region UPDATE into every slice POST the client was waiting on.
    // Its only consumer was the sum check, which enforced nothing MAX_SEQ
    // (a full slice count × slice size ≤ the ceiling, by the ceil() math)
    // doesn't already — so the route now writes the slice row and answers.
    expect(route).not.toContain("archiveBytes: { increment");
    expect(route).not.toContain("(scan.archiveBytes ?? 0) + file.size");
    // The intake SELECT stopped carrying the counter it no longer reads.
    expect(route).toContain("select: { ownerId: true, status: true }");
    // The one write that remains is the slice row itself.
    const insert = route.indexOf("prisma.scanChunk.create");
    const answer = route.indexOf('NextResponse.json({ ok: true, landed: seqRaw })', insert);
    expect(answer).toBeGreaterThan(-1);
    expect(route.slice(insert, answer)).not.toContain("prisma.scan.update");
  });

  it("a re-delivered slice is a no-op, not corruption", () => {
    // The (scanId, seq) unique pair decides: on P2002 the slice already
    // landed, so the route answers ok without touching the row.
    expect(route).toContain("Prisma.PrismaClientKnownRequestError");
    expect(route).toContain('"P2002"');
  });

  it("finalize validates like the single-body POST before queueing", () => {
    const magic = route.lastIndexOf("if (archive[0] !== ZIP_MAGIC[0]");
    const preflight = route.lastIndexOf("await preflightZip(archive)");
    const queued = route.lastIndexOf('status: "queued"');
    const pipeline = route.lastIndexOf("await processScanJob({ scanId });");
    expect(preflight).toBeGreaterThan(magic);
    expect(queued).toBeGreaterThan(preflight);
    // The pipeline fires after the response — queued at click, scanned to 300s.
    expect(pipeline).toBeGreaterThan(queued);
    expect(route).toContain("UnsafeArchiveError");
    expect(route).toContain("Archive too large (max ${MAX_UPLOAD_MB} MB).");
  });

  it("assembly reads the slices once, in order, and refuses gaps", () => {
    expect(route).toContain('orderBy: { seq: "asc" }');
    expect(route).toContain("Buffer.concat(chunks.map");
    // A missing middle slice is a restart, not a corrupt zip.
    expect(route).toContain("c.seq !== i");
    expect(route).toContain("c.bytes.byteLength !== CHUNK_SIZE_BYTES");
  });

  it("atomic rejects clean up the abandoned row; stray slices never outlive it", () => {
    // A rejected finalize must not leave an amber "uploading" ghost in the
    // rail: invalid zips delete their row before answering, and the row carries
    // its own slice rows with it (ON DELETE CASCADE). The pipeline collects
    // whatever slices remain on the success side.
    expect(route.match(/prisma\.scan\.delete/g)?.length).toBeGreaterThanOrEqual(5);
    // Finalize no longer collects slice rows anywhere: on a re-finalize they
    // are the row's live storage (the pipeline reads them), on reject the row
    // delete sweeps them, and on failure the pipeline's cleanup collects them.
    expect(route.match(/scanChunk\.deleteMany/g)).toBeNull();
  });

  it("chunked archives are never stored as a row blob — slices are the storage of record", () => {
    // The travel-once contract: finalize validates the assembled buffer but
    // stores only its size, so the ~31 MB blob write (and the pipeline's
    // re-read of it) are gone from every scan.
    expect(route).toContain('data: { archiveBytes: archive.byteLength, status: "queued" }');
    expect(route).not.toContain("data: { archive, archiveBytes");
    // The idempotent branch answers, it does not collect.
    expect(route).not.toContain("scanChunk.count({ where: { scanId } })");

    const pipelineFile = readFileSync("apps/web/src/lib/pipeline/index.ts", "utf8");
    // The pipeline materializes from slice rows and re-checks contiguity.
    expect(pipelineFile).toContain("prisma.scanChunk.findMany");
    expect(pipelineFile).toContain("Buffer.concat(sliceRows.map");
    // The slice query keys on the scan's FK column (scanId) — ScanChunk's own
    // id is a cuid PK, so a bare `where: { id: scanId }` compiles, matches
    // nothing, and fails every large upload as "no uploaded archive to scan".
    // Shipped exactly once (2026-10-30, prod); types cannot see this.
    expect(pipelineFile).toMatch(/scanChunk\.findMany\(\{[\s\S]{0,400}?where: \{ scanId/);
    expect(pipelineFile).not.toMatch(/scanChunk\.findMany\(\{[\s\S]{0,400}?where: \{ id:/);
    // Slices rank ahead of the row blob and object storage.
    const slice = pipelineFile.indexOf("sliceArchive");
    const blob = pipelineFile.indexOf("new Uint8Array(scan.archive)");
    const object = pipelineFile.indexOf("await getArchive(scan.archiveKey)");
    expect(slice).toBeGreaterThan(-1);
    expect(slice).toBeLessThan(blob);
    expect(blob).toBeLessThan(object);
    // And the run's cleanup collects them, success or failure.
    expect(pipelineFile).toContain("prisma.scanChunk.deleteMany");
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
      idx('router.push(`/scan/${scanId}`)'),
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
  it("slices are their own table keyed by (scan, position), cascade to the scan", () => {
    expect(schema).toContain("model ScanChunk {");
    expect(schema).toContain("@@unique([scanId, seq])");
    expect(schema).toContain("chunks         ScanChunk[]");
  });
});
