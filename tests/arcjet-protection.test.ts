import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";

/**
 * The Arcjet tier of the app's own protection.
 *
 * These tests exercise what is testable without an Arcjet account: the
 * disabled posture when no key is configured, the decision→response mapping
 * (429 for rate limits, unexplained 403 for everything else, fail-open with a
 * log on errors), and the wiring actually present on the guarded routes. Live
 * denial behaviour needs a real bot request against a keyed deployment — that
 * belongs to verification on the running server, not a unit test.
 */
import {
  arcjetStatus,
  arcjetDecisionResponse,
  USER_SCANS_PER_HOUR,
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

  it("advertises the per-user window the guard actually enforces", () => {
    // The chip is a posture claim; keep it tied to the constant the rule uses.
    expect(USER_SCANS_PER_HOUR).toBe(10);
  });
});

type ReasonKind = "rateLimit" | "bot" | "shield" | "other";

function fakeDecision(
  kind: ReasonKind,
  denied: boolean,
  errored = false
): Parameters<typeof arcjetDecisionResponse>[0] {
  return {
    isDenied: () => denied,
    isErrored: () => errored,
    reason: {
      isRateLimit: () => kind === "rateLimit",
      isBot: () => kind === "bot",
      toString: () => kind,
      message: `${kind} failed`,
    },
  } as unknown as Parameters<typeof arcjetDecisionResponse>[0];
}

describe("arcjet decision mapping", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("lets allowed decisions continue", () => {
    expect(arcjetDecisionResponse(fakeDecision("other", false), "edge")).toBeNull();
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("maps a rate-limit denial to retryable 429", () => {
    const res = arcjetDecisionResponse(fakeDecision("rateLimit", true), "edge");
    expect(res?.status).toBe(429);
  });

  it("maps bot denials to an unexplained 403", async () => {
    const res = arcjetDecisionResponse(fakeDecision("bot", true), "edge");
    expect(res?.status).toBe(403);
    // The detector's internals are not additions to a blocked client's
    // education; the body must not name the reason.
    expect(await res?.text()).not.toMatch(/bot|automated|detect/i);
  });

  it("maps shield denials to 403 as well", () => {
    expect(arcjetDecisionResponse(fakeDecision("shield", true), "user")?.status).toBe(403);
  });

  it("fails open on errors, but logs them", () => {
    // Fail-open is deliberate — an Arcjet outage must not take the endpoint
    // down — but it must never be silent, or a rule that never ran looks
    // exactly like one that ran and allowed.
    const res = arcjetDecisionResponse(fakeDecision("other", false, true), "edge");
    expect(res).toBeNull();
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("failing open"));
  });
});

describe("route wiring", () => {
  async function routeBody(rel: string) {
    const src = await import("node:fs/promises").then((fs) =>
      fs.readFile(new URL(rel, import.meta.url), "utf8")
    );
    return src.slice(src.indexOf("export async function POST"));
  }

  it("guards the scan route before auth, and bounds the account after it", async () => {
    const post = await routeBody("../apps/web/src/app/api/scans/route.ts");
    const guardAt = post.indexOf("arcjetGuard(req)");
    const ownerIdAt = post.indexOf("getOwnerId()");
    const userGuardAt = post.indexOf("arcjetUserGuard(");
    expect(guardAt).toBeGreaterThan(-1);
    expect(ownerIdAt).toBeGreaterThan(guardAt);
    expect(userGuardAt).toBeGreaterThan(ownerIdAt);
  });

  it("guards the public waitlist write", async () => {
    const post = await routeBody("../apps/web/src/app/api/waitlist/route.ts");
    const guardAt = post.indexOf("arcjetGuard(req)");
    expect(guardAt).toBeGreaterThan(-1);
    // It must run before the database write, not as a cleanup pass after it.
    expect(post.indexOf("prisma.waitlistEntry")).toBeGreaterThan(guardAt);
  });
});
