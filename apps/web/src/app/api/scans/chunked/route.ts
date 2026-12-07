import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { data } from "@scrut/db";
import { dispatchInlineScan } from "@/lib/scan-dispatch";
import {
  getOwnerId,
  ensureUser,
  refreshUserProfile,
  hasProPlan,
} from "@/lib/auth";
import { scanListTag, countCompletedScans } from "@/lib/scans";
import {
  PAYWALL_ENABLED,
  monthlyLimitBody,
  startOfUtcMonth,
  upgradeRequiredBody,
} from "@/lib/trials";
import { PRO_SCANS_PER_MONTH } from "@/lib/pricing";
import { clientIp, rateLimit, tooMany } from "@/lib/rate-limit";
import { queueBusyResponse, queueIsFull } from "@/lib/queue";
import { arcjetGuard, arcjetUserGuard } from "@/lib/arcjet";
import { CHUNK_SIZE_BYTES, configuredUploadMb } from "@/lib/upload-limit";
import { trackFunnel } from "@/lib/funnel";

export const runtime = "nodejs";
// Upload/finalize only. The scan itself runs on the standalone worker, so a
// deploy or a platform recycle cannot kill a running scan.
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
 *   url       → mints a short-lived Convex upload URL for one slice. The
 *               browser PUTs the bytes straight to storage and later sends
 *               only the storage id back, so the slice crosses the network
 *               once instead of twice.
 *   chunk     → stores one slice as its own ScanChunk row (multipart fallback)
 *               or attaches a directly uploaded object after verifying its
 *               real size. Chunks may arrive in any order and twice (retried
 *               requests are idempotent on the (scanId, seq) unique pair).
 *   finalize  → verifies the slice metadata is contiguous and bounded, then
 *               flips the row to "queued" in the same mutation that enqueues
 *               the job. The WORKER reads the slices, assembles the zip and
 *               applies the zip validations (magic bytes, preflightZip, size)
 *               before scanning. A 500 MB archive never runs in this function.
 *
 * Why a row per slice and not appending to Scan.archive: every append had to
 * re-read and re-write the whole assembled buffer, so an N-chunk upload moved
 * ~N²/2 chunks of cross-region bytes (~224 MB for a 25 MB zip in Mumbai) and
 * forced strictly sequential intake. Storing each slice once means one small
 * INSERT per chunk (the uploader runs 3-6 in parallel, depending on size) and
 * exactly one ordered read + one big write inside the worker.
 */

const MAX_UPLOAD_MB = configuredUploadMb(process.env.MAX_UPLOAD_MB);
const MAX_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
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
  if (step === "url") return mintChunkUrl(req);
  if (step === "chunk") return chunk(req);
  if (step === "finalize") return finalize(req);
  if (step === "abort") return abort(req);
  return badRequest("Unknown step — init, url, chunk, finalize or abort.");
}

/**
 * The uploader giving up, announced.
 *
 * A slice that never completes leaves the row saying "uploading", which the
 * dashboard renders as a scan that has not started yet — for up to the next
 * reaper run. The client knows the transfer is dead the moment it stops; it
 * should say so here rather than leave a ghost to expire.
 *
 * `deleteOne` refuses a row already queued or running, so a late abort fired
 * after a successful finalize cannot kill a live scan.
 */
async function abort(req: Request) {
  const ownerId = await getOwnerId();
  if (!ownerId) return badRequest("Sign in to finish the upload.", 401);

  let body: { scanId?: unknown };
  try {
    body = (await req.json()) as { scanId?: unknown };
  } catch {
    return badRequest("Could not read the abort request.");
  }
  const scanId = typeof body.scanId === "string" ? body.scanId : "";
  if (!scanId) return badRequest("Which upload is this?");

  await data.scans.deleteOne(scanId, ownerId).catch(() => {});
  return NextResponse.json({ ok: true });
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
  if (await queueIsFull()) return queueBusyResponse();

  // Same gate as the single-archive path: no free scans, and Pro is capped at
  // a fixed number of completed repo scans per UTC month. Paid at the moment
  // the row is created — an upload that never completes still burned its slot,
  // like any abandoned start.
  const monthStart = startOfUtcMonth();
  const isPro = PAYWALL_ENABLED ? await hasProPlan() : true;
  if (PAYWALL_ENABLED && !isPro) {
    return NextResponse.json(upgradeRequiredBody(), { status: 402 });
  }
  const usedThisMonth = await countCompletedScans(ownerId, monthStart);
  if (PAYWALL_ENABLED && isPro && usedThisMonth >= PRO_SCANS_PER_MONTH) {
    return NextResponse.json(monthlyLimitBody(), { status: 402 });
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

  // Identity's durable scan budget: the chunked start costs the same token
  // as the single-body one. Charged once here, never per chunk — a slow
  // upload must not multiply the price of one scan. Paid BEFORE the sweep
  // below: a start that is refused for budget must not destroy the upload it
  // would have replaced.
  const overBudget = await arcjetUserGuard(req, ownerId, { requested: 1 });
  if (overBudget) return overBudget;

  // One in-flight upload at a time — and LAST WINS: starting a new upload
  // cancels any half-finished one instead of locking the account for its
  // staleness window. The old resume contract is gone (chunks now travel in
  // parallel and a fresh upload re-sends everything), so a row from a killed
  // tab has nothing to resume: deleting it (cascade sweeps its slice rows)
  // beats leaving an invisible 30-minute lock on the account's next scan.
  const inflight = await data.scans.findUploading(ownerId);
  if (inflight) {
    await data.scans.deleteOne(inflight.id, ownerId).catch(() => {});
  }

  // The row is what claims the day's slot, so the claim rides the insert: a
  // separate count above can be passed by parallel starts, and the abandoned
  // upload is still the visitor's one scan for the day.
  const fresh = {
    ownerId,
    sourceName: name.slice(0, 200),
    sourceKind: "zip",
    status: "uploading",
    archiveKey: null,
    archiveStorageId: null,
    archiveBytes: 0,
  };
  const created = await data.scans.createGated(fresh, {
    since: monthStart,
    windowLimit: PRO_SCANS_PER_MONTH,
    activeLimit: 1,
  });
  if (!created.ok) {
    if (created.reason === "active") {
      return tooMany(60, "A scan is already running for this account. Wait for it to finish.");
    }
    return NextResponse.json(monthlyLimitBody(), { status: 402 });
  }
  const scan = created.scan;
  trackFunnel("scan_started", { ownerId, props: { kind: "zip_chunked" } });

  revalidateTag(scanListTag(ownerId));
  return NextResponse.json({
    ok: true,
    scanId: scan.id,
    chunkBytes: CHUNK_SIZE_BYTES,
    // Direct-to-storage is the fast path: the browser's bytes go straight to
    // Convex instead of landing in this function and being copied across the
    // network a second time. The kill switch keeps the old multipart route
    // usable if a deployment's storage CORS policy blocks the PUT.
    directUpload: process.env.CHUNK_DIRECT_UPLOAD !== "0",
    scansLeft: Math.max(0, PRO_SCANS_PER_MONTH - usedThisMonth - 1),
  });
}

/**
 * Mint one direct-upload URL for a slice.
 *
 * This is deliberately separate from the metadata claim: the browser asks for
 * a URL, PUTs the bytes straight to storage, then posts only the storage id
 * back. The old route made the function receive 3.5 MB and then forward the
 * same 3.5 MB to Convex, so every slice crossed the network twice and the
 * user waited for both legs. The URL is a one-object bearer grant, so it is
 * only minted after the caller proves they own a still-uploading scan, and
 * the claimed object is size-checked again in chunks.claim before it can
 * become a slice.
 */
async function mintChunkUrl(req: Request) {
  if (process.env.CHUNK_DIRECT_UPLOAD === "0") {
    return badRequest("Direct storage upload is disabled — use the standard upload.", 503);
  }
  const ownerId = await getOwnerId();
  if (!ownerId) return badRequest("Sign in to continue the upload.", 401);

  let body: { scanId?: unknown; seq?: unknown; size?: unknown };
  try {
    body = (await req.json()) as { scanId?: unknown; seq?: unknown; size?: unknown };
  } catch {
    return badRequest("Could not read the upload details. Try again.");
  }
  const scanId = typeof body.scanId === "string" ? body.scanId : "";
  const seq = typeof body.seq === "number" ? body.seq : NaN;
  const size = typeof body.size === "number" ? body.size : NaN;
  if (!scanId) return badRequest("Which upload is this chunk for?");
  if (!Number.isSafeInteger(seq) || seq < 0 || seq >= MAX_SEQ) {
    return badRequest("That chunk position is not part of this upload.");
  }
  if (!Number.isSafeInteger(size) || size <= 0 || size > CHUNK_SIZE_BYTES) {
    return badRequest("That chunk size is outside the accepted slice.");
  }

  const scan = await data.scans.get(scanId);
  if (!scan || scan.ownerId !== ownerId) {
    return badRequest("That upload no longer exists — start the scan again.", 404);
  }
  if (scan.status !== "uploading") {
    return badRequest("This upload was already finalized.", 409);
  }

  try {
    const url = await data.chunks.uploadUrl();
    return NextResponse.json({ ok: true, url, seq });
  } catch {
    // The client falls back to the multipart route when this is unavailable.
    return badRequest("Direct storage upload is unavailable — use the standard upload.", 503);
  }
}

/**
 * Attach a directly uploaded object. Only the storage id travels through this
 * function, never the slice bytes. Ownership and "still uploading" were
 * checked by the caller; chunks.claim verifies the object's real size and
 * re-checks the row inside the same serializable mutation.
 */
async function claimDirect(req: Request, scanId: string): Promise<Response> {
  if (process.env.CHUNK_DIRECT_UPLOAD === "0") {
    return badRequest("Direct storage upload is disabled — use the standard upload.", 503);
  }
  let body: { seq?: unknown; storageId?: unknown; size?: unknown };
  try {
    body = (await req.json()) as { seq?: unknown; storageId?: unknown; size?: unknown };
  } catch {
    return badRequest("Could not read that chunk — try again.");
  }
  const seq = typeof body.seq === "number" ? body.seq : NaN;
  const storageId = typeof body.storageId === "string" ? body.storageId : "";
  const size = typeof body.size === "number" ? body.size : NaN;
  if (!Number.isSafeInteger(seq) || seq < 0 || seq >= MAX_SEQ) {
    return badRequest("That chunk position is not part of this upload.");
  }
  if (!storageId) return badRequest("That chunk arrived without its storage id.");
  if (!Number.isSafeInteger(size) || size <= 0 || size > CHUNK_SIZE_BYTES) {
    return badRequest(`Chunks must be between 1 byte and the ${CHUNK_SIZE_BYTES} byte slice.`);
  }

  let landed: "landed" | "duplicate" | "rejected";
  try {
    landed = await data.chunks.claim({ scanId, seq, storageId, size });
  } catch {
    await data.chunks.discard(storageId).catch(() => {});
    return badRequest("That uploaded chunk could not be verified — try again.", 400);
  }
  if (landed === "rejected") {
    await data.chunks.discard(storageId).catch(() => {});
    return badRequest("This upload was already finalized, or the chunk size did not match.", 409);
  }
  if (landed === "duplicate") return NextResponse.json({ ok: true, duplicate: true });
  return NextResponse.json({ ok: true, landed: seq });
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

  const scan = await data.scans.get(scanId);
  if (!scan || scan.ownerId !== ownerId) {
    // Not owning it must read the same as it never existing.
    return badRequest("That upload no longer exists — start the scan again.", 404);
  }
  if (scan.status !== "uploading") {
    return badRequest("This upload was already finalized.", 409);
  }

  // Direct-to-storage path: the body is tiny JSON naming an object already in
  // Convex _storage. The multipart branch below remains the fallback (and the
  // only path when CHUNK_DIRECT_UPLOAD=0).
  if ((req.headers.get("content-type") ?? "").includes("application/json")) {
    return claimDirect(req, scanId);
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
  // cannot exceed the configured ceiling before the worker re-measures the
  // real assembled bytes.
  // The old running counter — one UPDATE stepped it on every POST —
  // enforced nothing this doesn't, and cost a second serial cross-region
  // round trip per slice: measured as the biggest avoidable share of a
  // chunk's server-side latency.

  const part = Buffer.from(await file.arrayBuffer());
  // One small storage write plus one small metadata INSERT — the whole point
  // of this shape: no re-reading or re-writing of the assembled archive.
  const storageId = await data.chunks.put(part);
  // Idempotent on (scanId, seq): a retried slice whose first delivery DID land
  // is answered ok after the mutation collects the duplicate's bytes. A slice
  // whose row was swept (a newer init won) is refused and its bytes collected
  // by the same mutation — never inserted against a scan that is gone.
  const landed = await data.chunks.add({
    scanId,
    seq: seqRaw,
    storageId,
    size: part.byteLength,
  });
  if (landed === "rejected") {
    return badRequest("This upload was already finalized.", 409);
  }
  if (landed === "duplicate") return NextResponse.json({ ok: true, duplicate: true });
  return NextResponse.json({ ok: true, landed: seqRaw });
}

async function finalize(req: Request) {
  const ownerId = await getOwnerId();
  if (!ownerId) return badRequest("Sign in to finish the upload.", 401);
  if (await queueIsFull()) return queueBusyResponse();

  let body: { scanId?: unknown };
  try {
    body = (await req.json()) as { scanId?: unknown };
  } catch {
    return badRequest("Could not read the finalize request.");
  }
  const scanId = typeof body.scanId === "string" ? body.scanId : "";
  if (!scanId) return badRequest("Which upload is this?");

  const scan = await data.scans.get(scanId);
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

  const dropUpload = () => data.scans.deleteOne(scanId, ownerId).catch(() => {});

  // Metadata-only read: the worker downloads and assembles the slices.
  const chunks = await data.chunks.listWithUrls(scanId);
  if (chunks.length === 0) {
    await dropUpload();
    return badRequest("The upload did not transfer — start the scan again.");
  }
  // Contiguous 0..N: a gap means a slice is missing, not corrupt — restart.
  // Every slice but the last must be a full one, or a middle piece went
  // missing way too. Both read as the same failure, and rows are cleaned.
  const whole = chunks.length;
  if (chunks.some((c, i) => c.seq !== i)) {
    await dropUpload();
    return badRequest("Pieces of the upload are missing — start the scan again.");
  }
  if (chunks.some((c, i) => i < whole - 1 && c.size !== CHUNK_SIZE_BYTES)) {
    await dropUpload();
    return badRequest("Pieces of the upload are missing — start the scan again.");
  }

  // The request does not assemble the archive. It only proves the slice
  // metadata is contiguous and bounded, then commits `uploading → queued` in
  // one mutation. The worker downloads the slices and validates the actual zip
  // (magic bytes, preflight, extraction limits) before scanning. That is what
  // keeps a 500 MB upload out of a 300-second HTTP invocation.
  const archiveBytes = chunks.reduce((sum, c) => sum + c.size, 0);
  if (archiveBytes > MAX_BYTES) {
    await dropUpload();
    return badRequest(`Archive too large (max ${MAX_UPLOAD_MB} MB).`, 413);
  }
  if (archiveBytes < 22) {
    await dropUpload();
    return badRequest("That archive looks empty.");
  }

  // The transition is the admission decision: two finalize requests racing
  // each other both pass the checks above, and only the one whose mutation
  // actually moved the row to queued may enqueue the scan. The queue insert is
  // part of that same mutation.
  const finalized = await data.chunks.finalize(scanId, archiveBytes);
  if (!finalized.ok) {
    if (finalized.reason === "not-uploading") {
      return NextResponse.json({ ok: true, scanId, sourceName: scan.sourceName, sourceKind: "zip" });
    }
    await dropUpload();
    return badRequest("Pieces of the upload are missing — start the scan again.");
  }

  const monthStart = startOfUtcMonth();
  const usedThisMonth = await countCompletedScans(ownerId, monthStart);

  revalidateTag(scanListTag(ownerId));
  dispatchInlineScan(scanId, () => revalidateTag(scanListTag(ownerId)));
  void refreshUserProfile().catch(() => {});
  return NextResponse.json({
    ok: true,
    scanId,
    sourceName: scan.sourceName,
    sourceKind: "zip",
    scansLeft: Math.max(0, PRO_SCANS_PER_MONTH - usedThisMonth - 1),
  });
}
