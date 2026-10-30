import { NextResponse, after } from "next/server";
import { revalidateTag } from "next/cache";
import { prisma, Prisma } from "@vibesec/db";
import { processScanJob } from "@/lib/pipeline";
import { preflightZip, UnsafeArchiveError } from "@/lib/pipeline/extract";
import { getOwnerId, ensureUser, hasUnlimitedScans } from "@/lib/auth";
import { scanListTag, countCompletedScans } from "@/lib/scans";
import {
  FREE_SCANS_PER_DAY,
  PAYWALL_ENABLED,
  nextUtcDayStart,
  startOfUtcDay,
} from "@/lib/trials";
import { clientIp, rateLimit, tooMany } from "@/lib/rate-limit";
import { arcjetGuard, arcjetUserGuard } from "@/lib/arcjet";
import { CHUNK_SIZE_BYTES, configuredUploadMb } from "@/lib/upload-limit";

export const runtime = "nodejs";
// Same ceiling as /api/scans: a chunked archive still runs through the same
// pipeline after the response, and Fluid compute (vercel.json) makes this 300s.
export const maxDuration = 300;

/**
 * Chunked archive intake — how a project bigger than Vercel's request-body
 * cap (~4.5 MB) still reaches the scanner.
 *
 * The platform kills any single larger body *before this code runs* (413
 * FUNCTION_PAYLOAD_TOO_LARGE — the client cannot even read our own error).
 * The fix is not a bigger server: it is not sending one body. The uploader
 * slices the zip into CHUNK_SIZE_BYTES pieces and this route
 *
 *   init      → opens the scan row now (status "uploading"), paying the same
 *               gates as a normal start: edge guard, sign-in, the per-account
 *               rate limit, the free-tier day window, the token bucket.
 *   chunk     → stores one slice as its own ScanChunk row. Chunks may arrive
 *               in any order and twice (retried requests are idempotent on
 *               the (scanId, seq) unique pair) — nothing here requires a
 *   finalize  → reads the slice rows ONCE in sequence order, concatenates,
 *               applies every validation the normal POST applies to a whole
 *               zip (magic bytes, preflightZip, size) and only then writes
 *               the assembled archive to the scan row, flips it to "queued"
 *               and hands the pipeline its job.
 *
 * Why a row per slice and not appending to Scan.archive: every append had to
 * re-read and re-write the whole assembled buffer, so an N-chunk upload moved
 * ~N²/2 chunks of cross-region bytes (~224 MB for a 25 MB zip in Mumbai) and
 * forced strictly sequential intake. Storing each slice once means one small
 * INSERT per chunk (the uploader runs three in parallel) and exactly one
 * ordered read + one big write at the end.
 */

const MAX_UPLOAD_MB = configuredUploadMb(process.env.MAX_UPLOAD_MB);
const MAX_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
const ZIP_MAGIC = [0x50, 0x4b]; // "PK"
/**
 * Seqs at or over this can never belong to a contiguous zip — reject cheap.
 * It is ALSO the total's structural bound: at most MAX_SEQ slices can exist
 * for one upload, each ≤ one chunk, so this integer — not a running sum —
 * is what keeps the archive under the ceiling before finalize measures it
 * exactly.
 */
const MAX_SEQ = Math.ceil(MAX_BYTES / CHUNK_SIZE_BYTES);

/** One in-flight upload per account: each needs the row's write head. */
function badRequest(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function POST(req: Request) {
  const step = new URL(req.url).searchParams.get("step");
  if (step === "init") return init(req);
  if (step === "chunk") return chunk(req);
  if (step === "finalize") return finalize(req);
  return badRequest("Unknown step — init, chunk or finalize.");
}

async function init(req: Request) {
  // Edge rules first, exactly like the single-archive POST we mirror.
  const blocked = await arcjetGuard(req);
  if (blocked) return blocked;

  const ownerId = await getOwnerId();
  if (!ownerId) return badRequest("Sign in to start a scan.", 401);

  // The Scan row carries a foreign key to User — same mirror-upsert as POST.
  await ensureUser();

  const ip = clientIp(req);
  const rl = rateLimit(`scan:${ownerId}:${ip}`, 10, 60 * 60 * 1000);
  if (!rl.ok) {
    return tooMany(rl.retryAfterSec, "Too many scans started from this network. Try again later.");
  }

  // One completed scan per UTC day for free accounts — the same gate the
  // single-archive path enforces, paid at the moment the row is created: an
  // upload that never completes burned its slot, like any abandoned start.
  const dayStart = startOfUtcDay();
  const usedToday = await countCompletedScans(ownerId, dayStart);
  const unlimited = PAYWALL_ENABLED ? await hasUnlimitedScans() : true;
  const trialsLeft = Math.max(0, FREE_SCANS_PER_DAY - usedToday);
  if (PAYWALL_ENABLED && !unlimited && trialsLeft <= 0) {
    return NextResponse.json(
      {
        error: "free_limit_reached",
        message:
          FREE_SCANS_PER_DAY === 1
            ? "Free accounts get 1 scan a day. Your next scan unlocks at midnight UTC."
            : `Free accounts get ${FREE_SCANS_PER_DAY} scans a day. Your next scan unlocks at midnight UTC.`,
        resetsAt: nextUtcDayStart().toISOString(),
      },
      { status: 402 }
    );
  }

  let declared: { name?: unknown; size?: unknown };
  try {
    declared = (await req.json()) as { name?: unknown; size?: unknown };
  } catch {
    return badRequest("Could not read the upload details. Try again.");
  }
  const name = typeof declared.name === "string" ? declared.name.trim() : "";
  const size = typeof declared.size === "number" ? declared.size : NaN;
  if (!name.toLowerCase().endsWith(".zip")) {
    return badRequest("Upload a .zip of your project.");
  }
  if (!Number.isFinite(size) || size < 22) {
    return badRequest("That archive looks empty.");
  }
  if (size > MAX_BYTES) {
    return badRequest(`Archive too large (max ${MAX_UPLOAD_MB} MB).`, 413);
  }

  // One in-flight upload at a time — and LAST WINS: starting a new upload
  // cancels any half-finished one instead of locking the account for its
  // staleness window. The old resume contract is gone (chunks now travel in
  // parallel and a fresh upload re-sends everything), so a row from a killed
  // tab has nothing to resume: deleting it (cascade sweeps its slice rows)
  // beats leaving an invisible 30-minute lock on the account's next scan.
  const inflight = await prisma.scan.findFirst({
    where: { ownerId, status: "uploading" },
    orderBy: { createdAt: "desc" },
  });
  if (inflight) {
    await prisma.scan.delete({ where: { id: inflight.id } }).catch(() => {});
  }

  // Identity's durable scan budget: the chunked start costs the same token
  // as the single-body one. Charged once here, never per chunk — a slow
  // upload must not multiply the price of one scan.
  const overBudget = await arcjetUserGuard(req, ownerId, { requested: 1 });
  if (overBudget) return overBudget;

  const scan = await prisma.scan.create({
    data: {
      ownerId,
      sourceName: name.slice(0, 200),
      sourceKind: "zip",
      status: "uploading",
      archiveKey: null,
      archive: null,
      archiveBytes: 0,
    },
  });

  revalidateTag(scanListTag(ownerId));
  return NextResponse.json({
    ok: true,
    scanId: scan.id,
    chunkBytes: CHUNK_SIZE_BYTES,
    trialsLeft,
  });
}

async function chunk(req: Request) {
  // No edge/Arcjet guard by design: a large upload IS several requests, and
  // the per-IP window (20/h) would deny legit multi-chunk archives. The abuse
  // boundary is ownership anyway — bytes land only on the caller's own
  // "uploading" row — and the totals are bounded by the slice-count ceiling
  // (MAX_SEQ) below and again at finalize, exactly.
  const ownerId = await getOwnerId();
  if (!ownerId) return badRequest("Sign in to continue the upload.", 401);

  const url = new URL(req.url);
  const scanId = url.searchParams.get("scanId");
  if (!scanId) return badRequest("Which upload is this chunk for?");

  const scan = await prisma.scan.findUnique({
    where: { id: scanId },
    select: { ownerId: true, status: true },
  });
  if (!scan || scan.ownerId !== ownerId) {
    // Not owning it must read the same as it never existing.
    return badRequest("That upload no longer exists — start the scan again.", 404);
  }
  if (scan.status !== "uploading") {
    return badRequest("This upload was already finalized.", 409);
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return badRequest("Could not read that chunk — try again.");
  }
  const file = form.get("file");
  const seqRaw = Number(form.get("seq"));
  if (!(file instanceof File) || !Number.isSafeInteger(seqRaw) || seqRaw < 0) {
    return badRequest("That chunk arrived without its bytes or position.");
  }
  if (seqRaw >= MAX_SEQ) {
    return badRequest("That archive is too finely sliced — restart the upload.");
  }
  if (file.size <= 0 || file.size > CHUNK_SIZE_BYTES) {
    return badRequest(`Chunks must be between 1 byte and the ${CHUNK_SIZE_BYTES} byte slice.`);
  }

  // Total guard: the structural bound is the slice COUNT, not a running sum.
  // `MAX_SEQ = ceil(MAX_BYTES / CHUNK_SIZE_BYTES)` means at most that many
  // slices can ever exist for one upload (each ≤ one chunk), so the archive
  // cannot exceed the ceiling no matter in which order the three parallel
  // workers land — and finalize still measures the assembled bytes exactly.
  // The old running counter — one UPDATE stepped it on every POST —
  // enforced nothing this doesn't, and cost a second serial cross-region
  // round trip per slice: measured as the biggest avoidable share of a
  // chunk's server-side latency.

  const part = Buffer.from(await file.arrayBuffer());
  try {
    // One small INSERT — the whole point of this storage shape: no re-reading
    // or re-writing of the assembled archive, no cross-region concat per call.
    await prisma.scanChunk.create({
      data: { scanId, seq: seqRaw, bytes: part },
    });
  } catch (err) {
    // The (scanId, seq) pair is unique: a retried request whose first delivery
    // DID land is answered ok without touching the row — duplicate delivery
    // never stores the slice twice.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return NextResponse.json({ ok: true, duplicate: true });
    }
    throw err;
  }
  return NextResponse.json({ ok: true, landed: seqRaw });
}

async function finalize(req: Request) {
  const ownerId = await getOwnerId();
  if (!ownerId) return badRequest("Sign in to finish the upload.", 401);

  let body: { scanId?: unknown };
  try {
    body = (await req.json()) as { scanId?: unknown };
  } catch {
    return badRequest("Could not read the finalize request.");
  }
  const scanId = typeof body.scanId === "string" ? body.scanId : "";
  if (!scanId) return badRequest("Which upload is this?");

  const scan = await prisma.scan.findUnique({
    where: { id: scanId },
    select: { ownerId: true, status: true, sourceName: true },
  });
  if (!scan || scan.ownerId !== ownerId) {
    return badRequest("That upload no longer exists — start the scan again.", 404);
  }
  if (scan.status !== "uploading") {
    // Idempotent: a retry whose first delivery committed before the response
    // was lost must still read as success. The slices are the row's LIVE
    // storage now — the pipeline reads them to materialize its zip and
    // collects them in its own cleanup — so this branch only answers; it
    // never collects.
    return NextResponse.json({ ok: true, scanId, sourceName: scan.sourceName, sourceKind: "zip" });
  }

  // The one ordered read of the whole upload, right before assembly.
  const chunks = await prisma.scanChunk.findMany({
    where: { scanId },
    orderBy: { seq: "asc" },
    select: { seq: true, bytes: true },
  });
  if (chunks.length === 0) {
    await prisma.scan.delete({ where: { id: scanId } }).catch(() => {});
    return badRequest("The upload did not transfer — start the scan again.");
  }
  // Contiguous 0..N: a gap means a slice is missing, not corrupt — restart.
  // Every slice but the last must be a full one, or a middle piece went
  // missing way too. Both read as the same failure, and rows are cleaned.
  const whole = chunks.length;
  if (chunks.some((c, i) => c.seq !== i)) {
    await prisma.scan.delete({ where: { id: scanId } }).catch(() => {});
    return badRequest("Pieces of the upload are missing — start the scan again.");
  }
  if (chunks.some((c, i) => i < whole - 1 && c.bytes.byteLength !== CHUNK_SIZE_BYTES)) {
    await prisma.scan.delete({ where: { id: scanId } }).catch(() => {});
    return badRequest("Pieces of the upload are missing — start the scan again.");
  }
  const archive = Buffer.concat(chunks.map((c) => Buffer.from(c.bytes)));
  if (archive.byteLength > MAX_BYTES) {
    await prisma.scan.delete({ where: { id: scanId } }).catch(() => {});
    return badRequest(`Archive too large (max ${MAX_UPLOAD_MB} MB).`, 413);
  }
  if (archive.byteLength < 22) {
    await prisma.scan.delete({ where: { id: scanId } }).catch(() => {});
    return badRequest("That archive looks empty.");
  }

  // Everything the single-archive POST checks, checked here before the row
  // can become a real scan: magic bytes first (cheap), the central-directory
  // preflight second (a bomb refuses for the price of a header parse).
  if (archive[0] !== ZIP_MAGIC[0] || archive[1] !== ZIP_MAGIC[1]) {
    await prisma.scan.delete({ where: { id: scanId } }).catch(() => {});
    return badRequest("That file is not a valid .zip archive.");
  }
  try {
    await preflightZip(archive);
  } catch (err) {
    if (err instanceof UnsafeArchiveError) {
      await prisma.scan.delete({ where: { id: scanId } }).catch(() => {});
      return badRequest(err.message);
    }
    throw err;
  }

  // Accepted: the slices themselves are the storage of record. Storing the
  // assembled blob here was one more ~31 MB cross-region write per scan —
  // plus the pipeline then had to read it back for extraction. Both retired:
  // the pipeline streams these same rows onto its local disk and collects
  // them in its cleanup. A crash between here and the pipeline start loses
  // nothing — the row reads "queued", and the idempotent branch above still
  // answers success without touching live slices.
  await prisma.scan.update({
    where: { id: scanId },
    data: { archiveBytes: archive.byteLength, status: "queued" },
  });

  const dayStart = startOfUtcDay();
  const usedToday = await countCompletedScans(ownerId, dayStart);
  const trialsLeft = Math.max(0, FREE_SCANS_PER_DAY - usedToday);

  revalidateTag(scanListTag(ownerId));
  after(async () => {
    try {
      await processScanJob({ scanId });
    } catch (err) {
      console.error(`[scan ${scanId}] pipeline threw`, err);
    } finally {
      revalidateTag(scanListTag(ownerId));
    }
  });
  return NextResponse.json({
    ok: true,
    scanId,
    sourceName: scan.sourceName,
    sourceKind: "zip",
    trialsLeft,
  });
}
