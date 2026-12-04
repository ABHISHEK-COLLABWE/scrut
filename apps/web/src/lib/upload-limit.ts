/**
 * The effective upload limit, in one place.
 *
 * Two ceilings stack, and the lower one wins:
 *
 *   1. MAX_UPLOAD_MB — the app's own guard, which reads the archive and
 *      returns a clean 413.
 *   2. The serverless platform's request-body cap (~4.5 MB on Vercel's
 *      hosted runtime). Bodies larger than that are killed by the
 *      infrastructure *before any code runs*, so the client sees a dead
 *      request — the misleading "network error" — rather than our 413.
 *
 * The route therefore enforces `min(MAX_UPLOAD_MB, PLATFORM_BODY_MB)`:
 * raising MAX_UPLOAD_MB in a dashboard without touching the platform
 * reality would otherwise send every oversized upload into the
 * infrastructure reject instead of the honest 413.
 *
 * On non-serverless hosts (self-hosted, local dev) the platform cap does
 * not apply, which PLATFORM_BODY_MB = 0 disables.
 */

/** Vercel's hosted serverless request-body ceiling, in MB. */
export const PLATFORM_BODY_MB = 4.5;

/**
 * The largest archive the app should accept, MB. `platformApplies` says
 * whether the request travels through a serverless body cap (true on
 * Vercel, false when self-hosted).
 */
export function effectiveUploadMb(
  configuredMb: number | undefined,
  platformApplies: boolean
): number {
  const configured = Number.isFinite(configuredMb) && configuredMb! > 0 ? configuredMb! : 500;
  if (!platformApplies) return configured;
  return Math.min(configured, PLATFORM_BODY_MB);
}

/** True when `bytes` exceeds the given MB limit. */
export function exceedsLimit(bytes: number, limitMb: number): boolean {
  return bytes > limitMb * 1024 * 1024;
}

/**
 * The message for an oversized selection — specific about what arrived,
 * what fits, and what usually fixes it. Shared by the pre-flight check
 * and the transport-failure fallback so both tell the same truth.
 */
export function oversizeMessage(actualBytes: number, limitMb: number, name?: string): string {
  const mb = (actualBytes / (1024 * 1024)).toFixed(1);
  const what = name ? `"${name}" is ${mb} MB` : `that upload is ${mb} MB`;
  return (
    `${what} — the scanner accepts up to ${limitMb} MB. ` +
    "Zip only your source: node_modules, build output and media are the usual culprits."
  );
}

/**
 * The chunked ingest path (see /api/scans/chunked): a single upload split
 * across several requests, each of which fits the platform body cap, so the
 * archive's TOTAL never has to. These constants are the whole contract
 * between the uploader and the route.
 */

/** Per-chunk body ceiling the server enforces, MB — headroom under 4.5 for multipart overhead. */
export const CHUNK_BODY_MB = 4;

/**
 * The client-side slice size in bytes, declared to the uploader by the init
 * step (so a future retune here propagates without touching the client).
 * Slices travel in parallel (three, or more when the direct-to-storage path
 * can afford the lanes) and may be re-delivered by a flaky network — the
 * server keys them by (scanId, seq), so a duplicate is a no-op, not a
 * corruption.
 */
export const CHUNK_SIZE_BYTES = 3.5 * 1024 * 1024;

/**
 * Worker count for one chunked transfer.
 *
 * Direct-to-storage removes the second network leg, so a high-latency link can
 * profitably keep more slices in flight. The multipart fallback stays at three:
 * each lane is a serverless invocation holding a 3.5 MB buffer, and six of those
 * is avoidable memory pressure for no extra client throughput. The direct path
 * only sends bytes from the browser, then claims a tiny object id.
 */
export function uploadWorkers(sizeBytes: number, direct = true): number {
  if (!direct) return 3;
  if (sizeBytes >= 32 * 1024 * 1024) return 6;
  if (sizeBytes >= 12 * 1024 * 1024) return 4;
  return 3;
}

/**
 * Attempts per slice before the whole upload is called dead.
 *
 * A 3.5 MB slice is a long transfer, and a link that degrades under load (the
 * usual story for a big archive from home) drops requests that a second later
 * would have succeeded. Three attempts with 300 ms pauses spent that budget on
 * the first hiccup; five, doubling to a 6 s ceiling, rides it out. A duplicate
 * delivery is harmless, so being optimistic about retries costs nothing but
 * bytes already in flight.
 */
export const SLICE_ATTEMPTS = 5;

/**
 * The archive ceiling for the chunked path, WITHOUT the platform minimum:
 * chunks individually respect the body cap, so the platform's 4.5 MB limit
 * does not — and must not — apply to their total. Same default as
 * effectiveUploadMb's unconfigured branch.
 */
export function configuredUploadMb(configuredMb: string | undefined): number {
  const n = Number(configuredMb);
  return Number.isFinite(n) && n > 0 ? n : 500;
}

/**
 * How many slices an upload of `sizeBytes` splits into — the client's loop
 * bound and the server's cheap intake ceiling (a seq at or over a zip's own
 * count can never be part of the contiguous 0..N finalize requires).
 */
export function chunkCount(
  sizeBytes: number,
  chunkBytes: number = CHUNK_SIZE_BYTES
): number {
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes <= 0) return 0;
  return Math.ceil(sizeBytes / chunkBytes);
}

/**
 * The limit the promise carries — product copy, llms.txt, any surface that
 * tells a visitor how big a project may be. Derived from the same knob the
 * routes enforce (`MAX_UPLOAD_MB`, default 500) so the advertised number can
 * never drift from the enforced ceiling again: one value lives in this
 * module, every surface reads it. The request-body cap of the single-request
 * transport is below this and is transport detail the chunked intake routes
 * around; the enforcement copy sees is the chunked path's ceiling.
 */
export function advertisedUploadMb(): number {
  return configuredUploadMb(process.env.MAX_UPLOAD_MB);
}

