import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { rateLimit } from "../apps/web/src/lib/rate-limit";

/**
 * The in-memory limiter is the cheap local guard in front of Arcjet. Its one
 * subtle failure mode is the eviction sweep: buckets carrying different
 * windows share one Map, so a sweep that applies the *current* caller's window
 * resets every longer-window limit it walks past.
 */

const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("rateLimit", () => {
  it("refuses past the limit and reports the wait", () => {
    vi.setSystemTime(1_000_000);
    const key = "unit:basic";

    expect(rateLimit(key, 2, MINUTE)).toMatchObject({ ok: true, remaining: 1 });
    expect(rateLimit(key, 2, MINUTE)).toMatchObject({ ok: true, remaining: 0 });

    const refused = rateLimit(key, 2, MINUTE);
    expect(refused.ok).toBe(false);
    expect(refused.retryAfterSec).toBeGreaterThan(0);
  });

  it("frees the slot once the window has fully passed", () => {
    vi.setSystemTime(2_000_000);
    const key = "unit:reset";

    rateLimit(key, 1, MINUTE);
    expect(rateLimit(key, 1, MINUTE).ok).toBe(false);

    vi.setSystemTime(2_000_000 + MINUTE + 1);
    expect(rateLimit(key, 1, MINUTE).ok).toBe(true);
  });

  it("a short-window sweep never evicts a quieter hour-long bucket", () => {
    vi.setSystemTime(3_000_000);
    const key = "unit:long-window";
    expect(rateLimit(key, 1, HOUR).ok).toBe(true);

    // 61s later, a burst of short-window callers pushes the Map past its
    // key cap, which is what triggers the sweep. Under the old code the sweep
    // used THIS caller's 60s window and dropped the hour bucket.
    vi.setSystemTime(3_000_000 + 61_000);
    for (let i = 0; i < 10_001; i += 1) rateLimit(`unit:sweep:${i}`, 5, MINUTE);

    expect(rateLimit(key, 1, HOUR).ok).toBe(false);
  });
});
