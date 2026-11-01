/**
 * Dependency-free in-memory rate limiter (sliding window).
 *
 * Scope: per-process, best effort. A serverless instance neither shares its
 * Map nor survives a cold start, so anything that must hold fleet-wide lives in
 * Arcjet instead (`lib/arcjet.ts`). What this buys is the cheap local guard:
 * a loop against one warm instance is stopped before it costs a round trip.
 *
 * Why this exists: the endpoints here are the expensive ones. /api/scans spends
 * model tokens per call and /api/waitlist writes a row, so an unthrottled loop
 * is a direct bill.
 */

interface Window {
  hits: number[];
  /** The window this bucket was recorded under; sweep uses each bucket's own. */
  windowMs: number;
}

const buckets = new Map<string, Window>();
const MAX_KEYS = 10_000;

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  retryAfterSec: number;
}

/**
 * Drop buckets whose last hit has aged out of their OWN window.
 *
 * The window is read from the bucket, never from the caller: a 60s checkout
 * limit sweeping with its own window must not evict an hour-long scan budget
 * that merely went quiet, which would reset a live limit early.
 */
function sweep(now: number): void {
  for (const [key, w] of buckets) {
    const last = w.hits[w.hits.length - 1];
    if (last === undefined || last <= now - w.windowMs) {
      buckets.delete(key);
    }
  }
}

/**
 * Record a hit for `key` and report whether it is still under `limit`.
 */
export function rateLimit(key: string, limit: number, windowMs: number): RateLimitResult {
  const now = Date.now();
  const cutoff = now - windowMs;

  if (buckets.size > MAX_KEYS) sweep(now);

  const w = buckets.get(key);
  const hits = w ? w.hits.filter((t) => t > cutoff) : [];

  if (hits.length >= limit) {
    buckets.set(key, { hits, windowMs });
    const retryAfterSec = Math.max(1, Math.ceil((hits[0]! + windowMs - now) / 1000));
    return { ok: false, remaining: 0, retryAfterSec };
  }

  hits.push(now);
  buckets.set(key, { hits, windowMs });
  return { ok: true, remaining: limit - hits.length, retryAfterSec: 0 };
}

/**
 * Best-effort client identity for keying limits.
 *
 * Platform-set identity headers win first: `cf-connecting-ip` (Cloudflare)
 * and `x-real-ip` (Vercel, Railway) are written by the edge, so an attacker
 * cannot displace them with a client-supplied `x-forwarded-for`. Leftmost XFF
 * stays the last resort for plain single-proxy deployments, as documented
 * above; a spoofed fresh XFF per request can no longer rotate the bucket.
 */
export function clientIp(req: Request): string {
  for (const name of ["cf-connecting-ip", "x-real-ip"]) {
    const value = req.headers.get(name)?.trim();
    if (value) return value;
  }
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim();
  return "unknown";
}

/** Convenience wrapper: returns a 429 Response when the limit is exceeded. */
export function tooMany(retryAfterSec: number, message: string): Response {
  return new Response(JSON.stringify({ error: message }), {
    status: 429,
    headers: {
      "content-type": "application/json",
      "retry-after": String(retryAfterSec),
    },
  });
}
