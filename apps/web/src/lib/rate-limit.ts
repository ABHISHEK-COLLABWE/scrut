/**
 * Dependency-free in-memory rate limiter (sliding window).
 *
 * Scope: per-process. On a single long-running Node server (Railway, Docker)
 * this is a real limit. If the app is ever scaled to multiple instances, swap
 * the Map for Redis (we already run one) — the call signature stays the same.
 *
 * Why this exists: the unauthenticated endpoints here are the expensive ones.
 * /api/auth/request sends email (cost + spam vector) and /api/scans spends
 * model tokens per call, so an unthrottled loop is a direct bill.
 */

interface Window {
  hits: number[];
}

const buckets = new Map<string, Window>();
const MAX_KEYS = 10_000;

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  retryAfterSec: number;
}

function sweep(now: number, windowMs: number): void {
  for (const [key, w] of buckets) {
    if (w.hits.length === 0 || w.hits[w.hits.length - 1]! < now - windowMs) {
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

  if (buckets.size > MAX_KEYS) sweep(now, windowMs);

  const w = buckets.get(key);
  const hits = w ? w.hits.filter((t) => t > cutoff) : [];

  if (hits.length >= limit) {
    buckets.set(key, { hits });
    const retryAfterSec = Math.max(1, Math.ceil((hits[0]! + windowMs - now) / 1000));
    return { ok: false, remaining: 0, retryAfterSec };
  }

  hits.push(now);
  buckets.set(key, { hits });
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
