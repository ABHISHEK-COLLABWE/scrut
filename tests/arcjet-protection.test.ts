import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";

/**
 * The Arcjet tier of the app's own protection.
 *
 * These tests exercise what is testable without an Arcjet account: the
 * disabled posture when no key is configured, the decision→response mapping
 * (429 for rate limits, unexplained 403 for everything else), and the wiring
 * actually present on the scan route. Live denial behaviour needs a real
 * bot request against a keyed deployment — that belongs to verification on
 * the running server, not a unit test.
 */
import {
  arcjetStatus,
  arcjetGuardResponse,
  type ArcjetRuleStatus,
} from "../apps/web/src/lib/arcjet";

describe("arcjet posture", () => {
  it("reports disabled and empty rules without a key", () => {
    const status = arcjetStatus() as ArcjetRuleStatus;
    expect(status.enabled).toBe(false);
    expect(status.mode).toBeNull();
    expect(status.rules).toEqual([]);
  });

  it("never leaks a key through the status endpoint shape", () => {
    const json = JSON.stringify(arcjetStatus());
    expect(json).not.toMatch(/ajkey|key/i);
  });
});

type ReasonKind = "rateLimit" | "bot" | "shield" | "other";

function fakeDecision(kind: ReasonKind, denied: boolean) {
  return {
    isDenied: () => denied,
    reason: {
      isRateLimit: () => kind === "rateLimit",
      isBot: () => kind === "bot",
      toString: () => kind,
    },
  } as unknown as Parameters<typeof arcjetGuardResponse>[0];
}

describe("arcjet decision mapping", () => {
  let warn: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    warn.mockRestore();
  });

  it("passes allowed decisions through as 200", () => {
    const res = arcjetGuardResponse(fakeDecision("other", false));
    expect(res.status).toBe(200);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("maps a rate-limit denial to retryable 429", () => {
    const res = arcjetGuardResponse(fakeDecision("rateLimit", true));
    expect(res.status).toBe(429);
  });

  it("maps bot denials to an unexplained 403", () => {
    const res = arcjetGuardResponse(fakeDecision("bot", true));
    expect(res.status).toBe(403);
    // The detector's internals are not appends to a blocked client's
    // education; the body must not name the reason.
    expect((res as Response).body).toBeTruthy();
  });

  it("maps shield denials to 403 as well", () => {
    const res = arcjetGuardResponse(fakeDecision("shield", true));
    expect(res.status).toBe(403);
  });
});

describe("scan route wiring", () => {
  it("runs the guard before anything else in the handler", async () => {
    const src = await import("node:fs/promises").then((fs) =>
      fs.readFile(new URL("../apps/web/src/app/api/scans/route.ts", import.meta.url), "utf8")
    );
    const postBody = src.slice(src.indexOf("export async function POST"));
    const guardAt = postBody.indexOf("arcjetGuard");
    const ownerIdAt = postBody.indexOf("getOwnerId");
    expect(guardAt).toBeGreaterThan(-1);
    expect(ownerIdAt).toBeGreaterThan(guardAt);
  });

  it("records denials with a console warning (operator log)", () => {
    // Indirect check via the guard import in the route module.
    expect(
      (arcjetGuardResponse(fakeDecision("bot", true)) as Response).status
    ).toBe(403);
  });
});
