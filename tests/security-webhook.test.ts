import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The billing webhook is the only writer that can turn an account Pro, so an
 * unsigned request that reaches `applyPlan` is a free upgrade. These tests pin
 * the order: signature verification first, plan write last; no DB lookup on a
 * rejected signature; the raw body (not a re-serialisation) is what gets
 * verified; and the customer id outranks metadata when both are present.
 */

const h = vi.hoisted(() => {
  const unwrap = vi.fn();
  const state = {
    client: null as null | { webhooks: { unwrap: typeof unwrap } },
  };
  const db = {
    users: {
      getByCustomer: vi.fn(),
      getByClerk: vi.fn(),
      getBySubscription: vi.fn(),
      applyPlan: vi.fn(),
    },
  };
  return { state, db, unwrap };
});

vi.mock("@vibesec/db", () => ({ data: h.db }));
vi.mock("@/lib/billing", async () => {
  const actual =
    await vi.importActual<typeof import("../apps/web/src/lib/billing")>("@/lib/billing");
  return {
    ...actual,
    billingClient: () => h.state.client,
    // Entitlement maths is covered by its own tests; here the snapshot is fixed
    // so only auth and dispatch are under test.
    planFieldsFor: () => ({ plan: "pro", planStatus: "active", planRenewsAt: null, pro: true }),
  };
});

const route = await import("../apps/web/src/app/api/billing/webhook/route");

const ownerA = {
  clerkId: "user_a",
  planEventAt: null as Date | null,
  dodoSubscriptionId: null as string | null,
};

let savedWebhookKey: string | undefined;

const subscriptionEvent = (overrides: Record<string, unknown> = {}) => ({
  type: "subscription.active",
  timestamp: "2026-11-01T10:00:00.000Z",
  data: {
    status: "active",
    subscription_id: "sub_1",
    customer: { customer_id: "cus_1" },
    metadata: { clerk_user_id: "user_a" },
    next_billing_date: "2026-12-01T00:00:00.000Z",
    ...overrides,
  },
});

function signed(body: string, headers: Record<string, string> = {}) {
  return new Request("http://x/api/billing/webhook", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "webhook-id": "wh_1",
      "webhook-timestamp": "1762000000",
      "webhook-signature": "v1,stub",
      ...headers,
    },
    body,
  });
}

beforeEach(() => {
  savedWebhookKey = process.env.DODO_PAYMENTS_WEBHOOK_KEY;
  process.env.DODO_PAYMENTS_WEBHOOK_KEY = "whsec_test";
  h.state.client = { webhooks: { unwrap: h.unwrap } };
  h.unwrap.mockReset();
  h.db.users.getByCustomer.mockReset().mockResolvedValue(null);
  h.db.users.getByClerk.mockReset().mockResolvedValue(null);
  h.db.users.getBySubscription.mockReset().mockResolvedValue(null);
  h.db.users.applyPlan.mockReset().mockResolvedValue("applied");
});

afterEach(() => {
  if (savedWebhookKey === undefined) delete process.env.DODO_PAYMENTS_WEBHOOK_KEY;
  else process.env.DODO_PAYMENTS_WEBHOOK_KEY = savedWebhookKey;
});

describe("signature boundary", () => {
  it("reports unconfigured billing without verifying or writing", async () => {
    h.state.client = null;

    const res = await route.POST(signed("{}"));

    expect(res.status).toBe(503);
    expect(h.unwrap).not.toHaveBeenCalled();
    expect(h.db.users.applyPlan).not.toHaveBeenCalled();
  });

  it("names a missing webhook key as config, not a forged signature", async () => {
    delete process.env.DODO_PAYMENTS_WEBHOOK_KEY;

    const res = await route.POST(signed("{}"));

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      error: "billing_unavailable",
      message: "Webhook verification is not configured.",
    });
    expect(h.unwrap).not.toHaveBeenCalled();
    expect(h.db.users.getByCustomer).not.toHaveBeenCalled();
  });

  it("rejects an unsigned request before any lookup or write", async () => {
    h.unwrap.mockImplementation(() => {
      throw new Error("Missing webhook-key header");
    });

    const res = await route.POST(signed(JSON.stringify(subscriptionEvent())));

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_signature" });
    expect(h.db.users.getByCustomer).not.toHaveBeenCalled();
    expect(h.db.users.getByClerk).not.toHaveBeenCalled();
    expect(h.db.users.applyPlan).not.toHaveBeenCalled();
  });

  it("never echoes the verification failure into the response", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    h.unwrap.mockImplementation(() => {
      throw new Error("bad signature for secret whsec_live_abc123");
    });

    const res = await route.POST(signed("{}"));
    const text = await res.text();

    expect(res.status).toBe(400);
    expect(text).not.toContain("whsec");
    expect(text).not.toContain("bad signature");
  });

  it("verifies the raw body bytes and forwards only the three signature headers", async () => {
    const raw = '{\n  "type": "payment.succeeded",  "timestamp": "2026-11-01T10:00:00.000Z"\n}';
    h.unwrap.mockReturnValue({ type: "payment.succeeded" });

    await route.POST(signed(raw, { "x-forwarded-for": "1.2.3.4" }));

    expect(h.unwrap).toHaveBeenCalledTimes(1);
    const [body, opts] = h.unwrap.mock.calls[0]!;
    expect(body).toBe(raw);
    expect(opts.headers).toEqual({
      "webhook-id": "wh_1",
      "webhook-timestamp": "1762000000",
      "webhook-signature": "v1,stub",
    });
  });
});

describe("event dispatch", () => {
  it("leaves the plan alone for non-subscription events", async () => {
    h.unwrap.mockReturnValue({ type: "payment.succeeded" });

    const res = await route.POST(signed("{}"));

    expect(await res.json()).toEqual({ received: true });
    expect(h.db.users.applyPlan).not.toHaveBeenCalled();
  });

  it("applies the plan for the matched customer", async () => {
    h.db.users.getByCustomer.mockResolvedValue(ownerA);
    h.unwrap.mockReturnValue(subscriptionEvent());

    const res = await route.POST(signed("{}"));

    expect(res.status).toBe(200);
    expect(h.db.users.applyPlan).toHaveBeenCalledWith({
      clerkId: "user_a",
      plan: "pro",
      planStatus: "active",
      planRenewsAt: null,
      planEventAt: new Date("2026-11-01T10:00:00.000Z"),
      dodoCustomerId: "cus_1",
      dodoSubscriptionId: "sub_1",
    });
  });

  it("trusts the customer match over metadata naming another account", async () => {
    h.db.users.getByCustomer.mockResolvedValue(ownerA);
    h.unwrap.mockReturnValue(
      subscriptionEvent({ metadata: { clerk_user_id: "user_attacker" } })
    );

    await route.POST(signed("{}"));

    expect(h.db.users.applyPlan).toHaveBeenCalledWith(
      expect.objectContaining({ clerkId: "user_a" })
    );
    expect(h.db.users.getByClerk).not.toHaveBeenCalled();
  });

  it("falls back to the Clerk id in metadata when the customer is unlinked", async () => {
    h.db.users.getByClerk.mockResolvedValue({ ...ownerA, clerkId: "user_b" });
    h.unwrap.mockReturnValue(
      subscriptionEvent({ metadata: { clerk_user_id: "user_b" } })
    );

    await route.POST(signed("{}"));

    expect(h.db.users.applyPlan).toHaveBeenCalledWith(
      expect.objectContaining({ clerkId: "user_b" })
    );
  });

  it("falls back to the subscription id last", async () => {
    h.db.users.getBySubscription.mockResolvedValue({ ...ownerA, clerkId: "user_c" });
    h.unwrap.mockReturnValue(subscriptionEvent({ metadata: {} }));

    await route.POST(signed("{}"));

    expect(h.db.users.applyPlan).toHaveBeenCalledWith(
      expect.objectContaining({ clerkId: "user_c" })
    );
  });

  it("never matches an account by email alone", async () => {
    h.unwrap.mockReturnValue(
      subscriptionEvent({ metadata: {}, customer: { customer_id: "cus_1", email: "a@b.c" } })
    );

    const res = await route.POST(signed("{}"));
    const body = await res.json();

    expect(body).toEqual({ received: true, unmatched: true });
    expect(h.db.users.applyPlan).not.toHaveBeenCalled();
  });

  it("acknowledges an unmatched subscription without writing", async () => {
    h.unwrap.mockReturnValue(subscriptionEvent());

    const res = await route.POST(signed("{}"));

    expect(await res.json()).toEqual({ received: true, unmatched: true });
    expect(h.db.users.applyPlan).not.toHaveBeenCalled();
  });
});

describe("replay and ordering", () => {
  it("does not let a delayed event overwrite a newer snapshot", async () => {
    h.db.users.getByCustomer.mockResolvedValue({
      ...ownerA,
      planEventAt: new Date("2026-11-02T00:00:00.000Z"),
    });
    h.unwrap.mockReturnValue(subscriptionEvent());

    const res = await route.POST(signed("{}"));

    expect(await res.json()).toEqual({ received: true, stale: true });
    expect(h.db.users.applyPlan).not.toHaveBeenCalled();
  });

  it("reports a same-timestamp replay as stale when the mutation says so", async () => {
    h.db.users.getByCustomer.mockResolvedValue(ownerA);
    h.db.users.applyPlan.mockResolvedValue("stale");
    h.unwrap.mockReturnValue(subscriptionEvent());

    const res = await route.POST(signed("{}"));

    expect(await res.json()).toEqual({ received: true, stale: true });
  });

  it("acknowledges a vanished account instead of retry-looping", async () => {
    h.db.users.getByCustomer.mockResolvedValue(ownerA);
    h.db.users.applyPlan.mockResolvedValue("missing");
    h.unwrap.mockReturnValue(subscriptionEvent());

    const res = await route.POST(signed("{}"));

    expect(await res.json()).toEqual({ received: true, unmatched: true });
  });

  it("fails the delivery generically when the write throws", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.db.users.getByCustomer.mockResolvedValue(ownerA);
    h.db.users.applyPlan.mockRejectedValue(new Error("convex_write_failed secret"));
    h.unwrap.mockReturnValue(subscriptionEvent());

    const res = await route.POST(signed("{}"));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "update_failed" });
  });
});
