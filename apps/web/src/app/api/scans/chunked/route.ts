import { NextResponse, after } from "next/server";
import { revalidateTag } from "next/cache";
import { createWriteStream } from "node:fs";
import { open, rm, stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline as streamPipeline } from "node:stream/promises";
import { data } from "@vibesec/db";
import { processScanJob, scratchArchivePath } from "@/lib/pipeline";
import { preflightZipFile, UnsafeArchiveError } from "@/lib/pipeline/extract";
import {
  getOwnerId,
  ensureUser,
  refreshUserProfile,
  hasUnlimitedScans,
} from "@/lib/auth";
import { scanListTag, countCompletedScans } from "@/lib/scans";
import {
  FREE_SCANS_PER_DAY,
  PAYWALL_ENABLED,
  freeLimitBody,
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
  if (step === "abort") return abort(req);
  return badRequest("Unknown step — init, chunk, finalize or abort.");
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

  // One completed scan per UTC day for free accounts — the same gate the
  // single-archive path enforces, paid at the moment the row is created: an
  // upload that never completes burned its slot, like any abandoned start.
  const dayStart = startOfUtcDay();
  const usedToday = await countCompletedScans(ownerId, dayStart);
  const unlimited = PAYWALL_ENABLED ? await hasUnlimitedScans() : true;
  const trialsLeft = Math.max(0, FREE_SCANS_PER_DAY - usedToday);
  if (PAYWALL_ENABLED && !unlimited && trialsLeft <= 0) {
    return NextResponse.json(freeLimitBody(), { status: 402 });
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
  const created =
    PAYWALL_ENABLED && !unlimited
      ? await data.scans.createGated(fresh, {
          since: dayStart,
          dailyLimit: FREE_SCANS_PER_DAY,
        })
      : { ok: true as const, scan: await data.scans.create(fresh) };
  if (!created.ok) return NextResponse.json(freeLimitBody(), { status: 402 });
  const scan = created.scan;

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

  const scan = await data.scans.get(scanId);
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

  // The one ordered read of the whole upload, right before assembly.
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

  // Assemble on disk, one slice at a time. The old Promise.all held every
  // slice and then Buffer.concat's full copy — about twice the archive in
  // RAM, which capped real uploads well under the configured ceiling. One
  // slice of headroom is all the assembly needs now.
  //
  // The path is unique per invocation: two finalize requests racing on one
  // scan id each stream their own copy, and only the winner's file reaches
  // the pipeline.
  const zipPath = await scratchArchivePath(scanId);
  const discardZip = () => rm(zipPath, { force: true }).catch(() => {});
  try {
    const out = createWriteStream(zipPath);
    let finishErr: Error | null = null;
    const finished = new Promise<void>((resolve) => {
      out.once("finish", resolve);
      out.once("error", (err) => {
        finishErr = err;
        resolve();
      });
    });
    let received = 0;
    try {
      // Same three-wide window the uploader uses: three slices in flight keep
      // the transfers parallel without ever holding the whole archive.
      const WINDOW = 3;
      for (let start = 0; start < chunks.length; start += WINDOW) {
        const group = chunks.slice(start, start + WINDOW);
        const parts = await Promise.all(
          group.map(async (c) => {
            if (!c.url) throw new Error("slice expired");
            const res = await fetch(c.url);
            if (!res.ok || !res.body) {
              throw new Error(`slice ${c.seq} unreadable (${res.status})`);
            }
            return Buffer.from(await res.arrayBuffer());
          })
        );
        for (const part of parts) {
          received += part.byteLength;
          if (received > MAX_BYTES) throw new Error("archive too large");
          await streamPipeline(Readable.from(part), out, { end: false });
        }
      }
      out.end();
      await finished;
      if (finishErr) throw finishErr;
    } catch (err) {
      out.destroy();
      throw err;
    }
  } catch {
    await discardZip();
    await dropUpload();
    return badRequest("Pieces of the upload expired — start the scan again.");
  }

  const { size: archiveSize } = await stat(zipPath);
  if (archiveSize > MAX_BYTES) {
    await discardZip();
    await dropUpload();
    return badRequest(`Archive too large (max ${MAX_UPLOAD_MB} MB).`, 413);
  }
  if (archiveSize < 22) {
    await discardZip();
    await dropUpload();
    return badRequest("That archive looks empty.");
  }

  // Everything the single-archive POST checks, checked here before the row
  // can become a real scan: magic bytes first (cheap), the central-directory
  // preflight second (a bomb refuses for the price of a header parse).
  const head = Buffer.alloc(4);
  const fh = await open(zipPath, "r");
  try {
    await fh.read(head, 0, 4, 0);
  } finally {
    await fh.close();
  }
  if (head[0] !== ZIP_MAGIC[0] || head[1] !== ZIP_MAGIC[1]) {
    await discardZip();
    await dropUpload();
    return badRequest("That file is not a valid .zip archive.");
  }
  try {
    const preflight = await preflightZipFile(zipPath);
    if (preflight.entries === 0) {
      await discardZip();
      await dropUpload();
      return badRequest(
        "No scannable source files found — that archive is all assets, dependencies or build output."
      );
    }
  } catch (err) {
    await discardZip();
    if (err instanceof UnsafeArchiveError) {
      await dropUpload();
      return badRequest(err.message);
    }
    throw err;
  }

  // Accepted: the slices stay as the row's storage of record (a worker that
  // starts later can still re-read them), but this invocation already has the
  // validated archive on disk — it is handed to the pipeline instead of being
  // downloaded a second time.
  //
  // The transition is the admission decision, not a side effect: two finalize
  // requests racing each other both pass the check above, and only the one
  // whose mutation actually moved `uploading → queued` may start a pipeline.
  // Two pipelines on one scan id share one work directory, so the loser would
  // be reading files the winner had already deleted.
  const finalized = await data.chunks.finalize(scanId, archiveSize);
  if (!finalized.ok) {
    // This invocation's assembled copy is not the live archive either way, so
    // it goes first. Then the reason decides the story: "not-uploading" is the
    // race we expect — another finalize won and its pipeline owns the slices,
    // so this reads as the idempotent retry above. Anything else ("gap",
    // "empty", "missing") means the row is not a scan and never will be, and
    // answering ok here would navigate the user to a run that cannot start.
    await discardZip();
    if (finalized.reason === "not-uploading") {
      return NextResponse.json({ ok: true, scanId, sourceName: scan.sourceName, sourceKind: "zip" });
    }
    await dropUpload();
    return badRequest("Pieces of the upload are missing — start the scan again.");
  }

  const dayStart = startOfUtcDay();
  const usedToday = await countCompletedScans(ownerId, dayStart);
  const trialsLeft = Math.max(0, FREE_SCANS_PER_DAY - usedToday);

  revalidateTag(scanListTag(ownerId));
  after(async () => {
    // Profile drift re-syncs off the request path, same as the single-archive
    // POST — the upload never waits on Clerk for a cosmetic refresh.
    void refreshUserProfile().catch(() => {});
    try {
      await processScanJob({ scanId, archivePath: zipPath });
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
