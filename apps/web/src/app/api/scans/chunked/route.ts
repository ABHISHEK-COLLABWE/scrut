import { NextResponse, after } from "next/server";
import { revalidateTag } from "next/cache";
import { prisma } from "@vibesec/db";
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
import {
  CHUNK_BODY_MB,
  CHUNK_SIZE_BYTES,
  configuredUploadMb,
  expectedChunkOffset,
} from "@/lib/upload-limit";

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
 * slices the zip into CHUNK_SIZE_BYTES pieces; this route
 *
 *   init      → opens the scan row now (status "uploading"), paying the same
 *               gates as a normal start: edge guard, sign-in, the per-account
 *               rate limit, the free-tier day window, the token bucket.
 *   chunk     → appends one slice, strictly at the byte offset the row's
 *               current archiveBytes marks — so a dropped request resumes
 *               exactly where it stopped instead of corrupting the bytes.
 *   finalize  → applies every validation the normal POST applies to a whole
 *               zip (magic bytes, preflightZip, size) and only then flips the
 *               row to "queued" and hands the pipeline its job.
 *
 * Chunks accumulate on the scan row's archive column (the "db" backend of
 * archive-store). When an S3 bucket is configured the same protocol can move
 * its assembled bytes there — the finalize step is backend-agnostic by
 * reading the row either way.
 */

const MAX_UPLOAD_MB = configuredUploadMb(process.env.MAX_UPLOAD_MB);
const MAX_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
const CHUNK_BYTES_SERVER = CHUNK_BODY_MB * 1024 * 1024;
const ZIP_MAGIC = [0x50, 0x4b]; // "PK"

/** One in-flight upload per account: each needs the row's write head. */
const STALE_UPLOAD_MS = 30 * 60 * 1000;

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

  // One in-flight upload at a time: a second chunk writer has no head on the
  // row. A genuinely stale one (abandoned tab, dead phone) ages out of the
  // way instead of locking the account forever.
  const inflight = await prisma.scan.findFirst({
    where: { ownerId, status: "uploading" },
    orderBy: { createdAt: "desc" },
  });
  if (inflight) {
    const age = Date.now() - inflight.updatedAt.getTime();
    if (age < STALE_UPLOAD_MS) {
      return NextResponse.json(
        { error: "upload_in_progress", message: "An upload is already in progress — finish or restart it first." },
        { status: 409 }
      );
    }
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
  // No edge/Arcjet guard here by design: a large upload is several requests,
  // and the per-IP window (20/h) would deny legit multi-chunk archives.
  // The abuse boundary is ownership anyway — only your own "uploading" row
  // accepts bytes — and totals are capped below.
  const ownerId = await getOwnerId();
  if (!ownerId) return badRequest("Sign in to continue the upload.", 401);

  const url = new URL(req.url);
  const scanId = url.searchParams.get("scanId");
  if (!scanId) return badRequest("Which upload is this chunk for?");

  const scan = await prisma.scan.findUnique({
    where: { id: scanId },
    select: { ownerId: true, status: true, archive: true, archiveBytes: true },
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
  const indexRaw = Number(form.get("index"));
  if (!(file instanceof File) || !Number.isSafeInteger(indexRaw) || indexRaw < 0) {
    return badRequest("That chunk arrived without its bytes or position.");
  }
  if (file.size <= 0 || file.size > CHUNK_BYTES_SERVER) {
    return badRequest(`Chunks must be between 1 byte and ${CHUNK_BODY_MB} MB.`);
  }

  // Strict sequential intake: the row's byte count is the write head. A
  // repeated or reordered chunk is refused with the offset it should carry,
  // so an interrupted upload resumes instead of restarting.
  const bytesSoFar = scan.archiveBytes ?? 0;
  const offset = expectedChunkOffset(indexRaw, CHUNK_SIZE_BYTES);
  if (offset !== bytesSoFar) {
    return NextResponse.json(
      {
        error: "chunk_out_of_order",
        expectedOffset: bytesSoFar,
        expectedChunkIndex: Math.floor(bytesSoFar / CHUNK_SIZE_BYTES),
      },
      { status: 409 }
    );
  }

  const part = Buffer.from(await file.arrayBuffer());
  const assembled = Buffer.concat([Buffer.from(scan.archive ?? []), part]);
  if (assembled.byteLength > MAX_BYTES) {
    return badRequest(`Archive too large (max ${MAX_UPLOAD_MB} MB).`, 413);
  }

  await prisma.scan.update({
    where: { id: scanId },
    data: { archive: assembled, archiveBytes: assembled.byteLength },
  });
  return NextResponse.json({ ok: true, received: assembled.byteLength });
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
    select: { ownerId: true, status: true, archive: true, archiveBytes: true, sourceName: true },
  });
  if (!scan || scan.ownerId !== ownerId) {
    return badRequest("That upload no longer exists — start the scan again.", 404);
  }
  if (scan.status !== "uploading") {
    return badRequest("This upload was already finalized.", 409);
  }

  const archive = Buffer.from(scan.archive ?? []);
  if (archive.byteLength < 22) return badRequest("That archive looks empty.");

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

  await prisma.scan.update({ where: { id: scanId }, data: { status: "queued" } });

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
