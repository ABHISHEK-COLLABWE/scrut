import { describe, expect, it, vi } from "vitest";

/**
 * /api/health is public and polled by machines. The analyst view it returns
 * is *projected*, not echoed: the primary gateway's base URL (which LLM
 * provider this app talks to, and on what path) is attack-map detail an
 * anonymous visitor has no business learning. The documented public contract
 * — a boolean, a mode name, and public model ids — is exactly what survives.
 */

vi.mock("@vibesec/db", () => ({
  data: { health: { ping: vi.fn(async () => undefined) } },
}));

vi.mock("@/lib/billing", () => ({
  describeBillingConfig: () => ({ configured: false, webhookKey: "n/a" }),
}));

vi.mock("@vibesec/analyst", () => ({
  describeAnalystConfig: () => ({
    mode: "buddy",
    configured: true,
    provider: { baseUrl: "https://gateway.internal.example", keyPresent: true },
    panelSize: 2,
    panel: ["public-model-a", "public-model-b"],
    chains: { recon: ["public-model-a"] },
  }),
}));

const route = await import("../apps/web/src/app/api/health/route");

describe("the public health view of the AI layer", () => {
  it("never carries the AI gateway's base URL on the wire", async () => {
    const text = await (await route.GET()).text();
    expect(text).not.toContain("gateway.internal.example");
    expect(text).not.toContain("baseUrl");
  });

  it("keeps the documented public contract: mode, boolean, public model ids", async () => {
    const body = (await (await route.GET()).json()) as {
      ai: { mode: string; configured: boolean; keyPresent: boolean; panel: string[]; chains: Record<string, string[]> };
    };
    expect(body.ai.mode).toBe("buddy");
    expect(body.ai.configured).toBe(true);
    expect(body.ai.keyPresent).toBe(true);
    expect(body.ai.panel).toEqual(["public-model-a", "public-model-b"]);
    expect(body.ai.chains.recon).toEqual(["public-model-a"]);
  });

  it("survives a partially shaped analyst view without becoming a 500", async () => {
    // The health-config suite already drives `{ mode }` only — here the
    // projection must likewise omit, not throw.
    const vi2 = await import("vitest");
    vi2.vi.resetModules();
    await vi2.vi.doMock("@vibesec/analyst", () => ({
      describeAnalystConfig: () => ({ mode: "test" }),
    }));
    await vi2.vi.doMock("@vibesec/db", () => ({
      data: { health: { ping: vi2.vi.fn(async () => undefined) } },
    }));
    await vi2.vi.doMock("@/lib/billing", () => ({
      describeBillingConfig: () => ({ configured: false, webhookKey: "n/a" }),
    }));
    const fresh = await import("../apps/web/src/app/api/health/route");
    const res = await fresh.GET();
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ai: { mode: string; keyPresent?: boolean } };
    expect(body.ai.mode).toBe("test");
    expect(body.ai.keyPresent).toBeUndefined();
  });
});
