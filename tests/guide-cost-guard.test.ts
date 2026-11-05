import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The guide's cost walls, driven behaviorally against the REAL limiter.
 *
 * Everything expensive is bypassed — the guide is configured false, so an
 * admitted request stops at the honest 503 "offline on this deployment"
 * notice, which sits after both buckets are charged, exactly where real
 * traffic is priced. No model call, no network; the buckets take real
 * charges and the states are what an attacker would face.
 *
 * Wall 1 (identity): a signed-in visitor keys on their Clerk id — a value
 * nothing in the request can forge — so rotating spoofable headers mints
 * nothing for them. Anonymous visitors key on the ip heuristic, which header
 * rotation CAN remake: wall 2 (fleet ceiling) is the reason that forgery is
 * bounded. Budget 200, shared across this suite because a config test
 * exercises the same in-memory map the routes do.
 */

const h = vi.hoisted(() => {
  const state = { userId: null as string | null };
  return { state };
});

vi.mock("@/lib/auth", () => ({
  getOwnerId: vi.fn(async () => h.state.userId),
}));

vi.mock("@/lib/arcjet", () => ({
  arcjetGuard: vi.fn(async () => null),
  arcjetUserGuard: vi.fn(async () => null),
  arcjetStatus: () => ({ mode: "off" }),
}));

vi.mock("@/lib/chat-guide", () => ({
  guideConfigured: vi.fn(() => false),
  answerGuide: vi.fn(),
  speakOut: vi.fn(),
  transcribeClip: vi.fn(),
}));

// Read by the route at import time — the shared ceiling for this whole suite.
process.env.GUIDE_GLOBAL_MSGS_PER_HOUR = "200";

const guideRoute = await import("../apps/web/src/app/api/chat/guide/route");
const post = guideRoute.POST;

beforeEach(() => {
  h.state.userId = null;
});

afterEach(() => {
  delete process.env.GUIDE_GLOBAL_MSGS_PER_HOUR;
});

const ask = async (headers: Record<string, string>) =>
  post(
    new Request("http://localhost:3001/api/chat/guide", {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify({ message: "hi" }),
    })
  );

describe("the guide's cost walls", () => {
  it("caps a signed-in visitor on their account id — rotating identity headers mints nothing", async () => {
    h.state.userId = "user_pinned";
    const codes: number[] = [];
    for (let i = 0; i < 45; i++) {
      // A fresh spoofed ip on every request: the per-identity bucket must not
      // care what the ip header says while the Clerk id is present.
      codes.push((await ask({ "x-real-ip": `7.0.0.${i}` })).status);
    }
    expect(codes.filter((c) => c === 503).length).toBe(40); // admitted to the offline notice
    expect(codes.filter((c) => c === 429).length).toBe(5); // then capped BY THE ACCOUNT, not the ip
  });

  it("an anonymous visitor DID rotate past the identity cap — every fresh ip is its own bucket", async () => {
    const codes: number[] = [];
    for (let i = 0; i < 50; i++) {
      codes.push((await ask({ "x-real-ip": `7.1.1.${i}` })).status);
    }
    // None capped per-identity: rotation worked. This is the recorded hole
    // the fleet ceiling below exists to bound.
    expect(codes.filter((c) => c === 503).length).toBe(50);
    expect(codes.filter((c) => c === 429).length).toBe(0);
  });

  it("the fleet ceiling stops the rotation: minted buckets pay from one shared budget", async () => {
    // 40 (test 1) + 50 (test 2) admitted: 110 budget left of 200.
    const codes: number[] = [];
    for (let i = 0; i < 115; i++) {
      codes.push((await ask({ "x-real-ip": `7.2.1.${i}` })).status);
    }
    // 110 fresh buckets admitted, then the SHARED budget runs dry even though
    // every request carried a never-before-seen ip.
    expect(codes.filter((c) => c === 503).length).toBe(110);
    expect(codes.filter((c) => c === 429).length).toBe(5);
  });

  it("once the fleet ceiling is spent, a brand-new single ip is capped immediately", async () => {
    expect((await ask({ "x-real-ip": "8.8.8.8" })).status).toBe(429);
  });
});
