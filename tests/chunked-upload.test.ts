import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * The chunked intake: how a project bigger than Vercel's request-body cap
 * still reaches the scanner. The platform kills any single body over ~4.5 MB
 * (413 FUNCTION_PAYLOAD_TOO_LARGE) before app code runs, so the large-zip
 * path slices into per-request pieces and the SERVER reassembles with the
 * same validations the one-request POST applies.
 *
 * Units cover the shared constants; the route and uploader wiring follow the
 * source-assertion style this suite family uses.
 */
import {
  CHUNK_BODY_MB,
  CHUNK_SIZE_BYTES,
  configuredUploadMb,
  effectiveUploadMb,
  expectedChunkOffset,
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

  it("chunk offsets are strict multiples", () => {
    expect(expectedChunkOffset(0, CHUNK_SIZE_BYTES)).toBe(0);
    expect(expectedChunkOffset(3, CHUNK_SIZE_BYTES)).toBe(3 * CHUNK_SIZE_BYTES);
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

  it("one in-flight upload owns the account; stale ones age out", () => {
    expect(route).toContain('findFirst({\n    where: { ownerId, status: "uploading" }');
    expect(route).toContain("STALE_UPLOAD_MS");
  });

  it("chunks land only on their owner's uploading row, at the strict offset", () => {
    // Someone else's upload must read as nonexistent — the IDOR contract the
    // report page already holds.
    expect(route).toContain("scan.ownerId !== ownerId");
    expect(route).toContain("scan.status !== \"uploading\"");
    expect(route).toContain("expectedChunkOffset(indexRaw, CHUNK_SIZE_BYTES)");
    expect(route).toContain("offset !== bytesSoFar");
    expect(route).toContain("chunk_out_of_order");
  });

  it("finalize validates like the single-body POST before queueing", () => {
    const magic = route.lastIndexOf("if (archive[0] !== ZIP_MAGIC[0]");
    const preflight = route.lastIndexOf("await preflightZip(archive)");
    const queued = route.lastIndexOf('data: { status: "queued" }');
    const pipeline = route.lastIndexOf("await processScanJob({ scanId });");
    expect(preflight).toBeGreaterThan(magic);
    expect(queued).toBeGreaterThan(preflight);
    // The pipeline fires after the response — queued at click, scanned to 300s.
    expect(pipeline).toBeGreaterThan(queued);
    expect(route).toContain("UnsafeArchiveError");
    expect(route).toContain("Archive too large (max ${MAX_UPLOAD_MB} MB).");
  });

  it("atomic rejects clean up the abandoned row", () => {
    // A rejected finalize must not leave an amber "uploading" ghost in the
    // rail: invalid zips delete their row before answering.
    expect(route.match(/prisma\.scan\.delete/g)?.length).toBeGreaterThanOrEqual(3);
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

  it("walks init → chunks → finalize, and only then navigates", () => {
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

  it("shows real upload progress instead of a frozen Starting…", () => {
    expect(uploader).toContain("setPct(");
    expect(uploader).toContain('Uploading ${pct}%');
  });
});

describe("single-body route untouched", () => {
  it("still caps itself to what the platform accepts — now honestly here", () => {
    expect(singleRoute).toContain("effectiveUploadMb(");
    expect(singleRoute).toContain("(max ${MAX_UPLOAD_MB} MB)");
  });
});
