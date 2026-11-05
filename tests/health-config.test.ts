import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * /api/health is public. Its job is to make a silent misconfiguration visible
 * without ever echoing a secret: a deployment that can take money but cannot
 * verify the webhook that grants the plan must say so here.
 */

const h = vi.hoisted(() => ({
  ping: vi.fn(),
}));

vi.mock("@vibesec/db", () => ({ data: { health: { ping: h.ping } } }));
vi.mock("@vibesec/analyst", () => ({ describeAnalystConfig: () => ({ mode: "test" }) }));

const route = await import("../apps/web/src/app/api/health/route");

const KEYS = [
  "DODO_PAYMENTS_API_KEY",
  "DODO_LIVE_PAYMENT_KEY",
  "DODO_PAYMENTS_WEBHOOK_KEY",
] as const;
let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved = {};
  for (const k of KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  h.ping.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("billing config on /api/health", () => {
  it("reports billing as unconfigured when no API key exists", async () => {
    const body = await (await route.GET()).json();

    expect(body.billing).toEqual({ configured: false, webhookKey: "n/a" });
  });

  it("flags an API key without a webhook key", async () => {
    process.env.DODO_PAYMENTS_API_KEY = "dodo_key";

    const body = await (await route.GET()).json();

    expect(body.billing).toEqual({ configured: true, webhookKey: "missing" });
  });

  it("reports both keys present, and accepts the alias name", async () => {
    process.env.DODO_LIVE_PAYMENT_KEY = "dodo_key";
    process.env.DODO_PAYMENTS_WEBHOOK_KEY = "whsec_key";

    const body = await (await route.GET()).json();

    expect(body.billing).toEqual({ configured: true, webhookKey: "present" });
  });

  it("never serialises either secret", async () => {
    process.env.DODO_PAYMENTS_API_KEY = "dodo_live_SECRET_123";
    process.env.DODO_PAYMENTS_WEBHOOK_KEY = "whsec_SECRET_456";

    const text = await (await route.GET()).text();

    expect(text).not.toContain("SECRET_123");
    expect(text).not.toContain("SECRET_456");
  });

  it("still reports billing when the database is down", async () => {
    process.env.DODO_PAYMENTS_API_KEY = "dodo_key";
    h.ping.mockRejectedValue(new Error("db down"));

    const res = await route.GET();
    const body = await res.json();

    expect(res.status).toBe(503);
    expect(body.billing).toEqual({ configured: true, webhookKey: "missing" });
  });
});
