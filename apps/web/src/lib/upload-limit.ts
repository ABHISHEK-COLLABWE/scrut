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
