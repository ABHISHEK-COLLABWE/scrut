import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The in-memory limiter is the cheap local guard in front of the money: the
 * guide's model turns and the waitlist's rows are paid from these buckets,
 * so the mechanics must do exactly what their callers assume — a sliding
 * window per key, expiry on the window a bucket was opened with, and a
 * client-identity heuristic whose trust order is pinned here as a record of
 * exactly what it does and does not promise.
 *
 * `clientIp`'s order (cf-connecting-ip, then x-real-ip, then leftmost
 * x-forwarded-for) is spoofable wherever the deployment front does not own
 * those headers — the guide route's fleet ceiling is the compensating wall,
 * and `guide-cost-guard.test.ts` proves the rotation it permits is bounded.
 */

const lib = await import("../apps/web/src/lib/rate-limit.js");
const { rateLimit, clientIp } = lib;

function reqWith(headers: Record<string, string>): Request {
  return new Request("http://localhost:3001/api/chat/guide", {
    method: "POST",
    headers,
  });
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("rateLimit — sliding-window mechanics", () => {
  it("admits up to the limit, then refuses hard with a retry-after", () => {
    const key = "g:cap";
    expect(rateLimit(key, 3, 60_000).ok).toBe(true);
    expect(rateLimit(key, 3, 60_000).ok).toBe(true);
    expect(rateLimit(key, 3, 60_000).ok).toBe(true);
    const fourth = rateLimit(key, 3, 60_000);
    expect(fourth.ok).toBe(false);
    expect(fourth.remaining).toBe(0);
    expect(fourth.retryAfterSec).toBeGreaterThanOrEqual(1);
  });

  it("frees a bucket only by expiry, not by further requests", () => {
    const key = "g:exp";
    rateLimit(key, 2, 60_000);
    rateLimit(key, 2, 60_000);
    expect(rateLimit(key, 2, 60_000).ok).toBe(false);
    vi.advanceTimersByTime(60_001);
    expect(rateLimit(key, 2, 60_000).ok).toBe(true);
  });

  it("keys are independent — saturating one bucket never bumps another", () => {
    expect(rateLimit("g:alpha", 1, 60_000).ok).toBe(true);
    expect(rateLimit("g:beta", 1, 60_000).ok).toBe(true);
    expect(rateLimit("g:alpha", 1, 60_000).ok).toBe(false);
    expect(rateLimit("g:beta", 1, 60_000).ok).toBe(false);
  });

  it("expiry is measured per bucket: a short-window bucket ages out while a long-window neighbor keeps its hits", () => {
    const hourWindow = 60 * 60_000;
    rateLimit("g:hour", 2, hourWindow);
    rateLimit("g:hour", 2, hourWindow);
    rateLimit("g:minute", 2, 60_000);
    vi.advanceTimersByTime(61_000);
    // the hour bucket's two hits are still inside their window…
    expect(rateLimit("g:hour", 2, hourWindow).ok).toBe(false);
    // …the minute bucket's lone hit has expired.
    expect(rateLimit("g:minute", 2, 60_000).ok).toBe(true);
  });
});

describe("clientIp — the identity heuristic limiters key on", () => {
  it("prefers the platform-written cf-connecting-ip", () => {
    expect(
      clientIp(reqWith({ "cf-connecting-ip": "1.1.1.1", "x-real-ip": "2.2.2.2" }))
    ).toBe("1.1.1.1");
  });

  it("prefers x-real-ip over x-forwarded-for", () => {
    expect(
      clientIp(reqWith({ "x-real-ip": "2.2.2.2", "x-forwarded-for": "3.3.3.3, 4.4.4.4" }))
    ).toBe("2.2.2.2");
  });

  it("takes the leftmost x-forwarded-for entry as the last resort", () => {
    expect(clientIp(reqWith({ "x-forwarded-for": "3.3.3.3, 4.4.4.4" }))).toBe("3.3.3.3");
  });

  it("returns 'unknown' when no identity header is present", () => {
    expect(clientIp(reqWith({}))).toBe("unknown");
  });
});
