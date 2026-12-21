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
  const retrieve = vi.fn();
  const state = {
    client: null as null | {
      webhooks: { unwrap: typeof unwrap };
      payments: { retrieve: typeof retrieve };
    },
  };
  const db = {
    users: {
      getByCustomer: vi.fn(),
      getByClerk: vi.fn(),
      getBySubscription: vi.fn(),
      applyPlan: vi.fn(),
    },
    billing: {
      recordEvent: vi.fn(),
      applyHold: vi.fn(),
    },
  };
  return { state, db, unwrap, retrieve };
});

vi.mock("@scrut/db", () => ({ data: h.db }));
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
let savedMonthProduct: string | undefined;
let savedYearProduct: string | undefined;

const subscriptionEvent = (overrides: Record<string, unknown> = {}) => ({
  type: "subscription.active",
  timestamp: "2026-11-01T10:00:00.000Z",
  data: {
    status: "active",
    subscription_id: "sub_1",
    product_id: "prod_pro_month",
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
  savedMonthProduct = process.env.DODO_PRO_PRODUCT_ID;
  savedYearProduct = process.env.DODO_PRO_YEARLY_PRODUCT_ID;
  process.env.DODO_PAYMENTS_WEBHOOK_KEY = "whsec_test";
  process.env.DODO_PRO_PRODUCT_ID = "prod_pro_month";
  delete process.env.DODO_PRO_YEARLY_PRODUCT_ID;
  h.state.client = {
    webhooks: { unwrap: h.unwrap },
    payments: { retrieve: h.retrieve },
  };
  h.unwrap.mockReset();
  h.retrieve.mockReset().mockResolvedValue({
    payment_id: "pay_1",
    customer: { customer_id: "cus_1" },
    subscription_id: "sub_1",
  });
  h.db.users.getByCustomer.mockReset().mockResolvedValue(null);
  h.db.users.getByClerk.mockReset().mockResolvedValue(null);
  h.db.users.getBySubscription.mockReset().mockResolvedValue(null);
  h.db.users.applyPlan.mockReset().mockResolvedValue("applied");
  h.db.billing.recordEvent.mockReset().mockResolvedValue("recorded");
  h.db.billing.applyHold.mockReset().mockResolvedValue("applied");
});

afterEach(() => {
  if (savedWebhookKey === undefined) delete process.env.DODO_PAYMENTS_WEBHOOK_KEY;
  else process.env.DODO_PAYMENTS_WEBHOOK_KEY = savedWebhookKey;
  if (savedMonthProduct === undefined) delete process.env.DODO_PRO_PRODUCT_ID;
  else process.env.DODO_PRO_PRODUCT_ID = savedMonthProduct;
  if (savedYearProduct === undefined) delete process.env.DODO_PRO_YEARLY_PRODUCT_ID;
  else process.env.DODO_PRO_YEARLY_PRODUCT_ID = savedYearProduct;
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
      eventId: "wh_1",
      eventType: "subscription.active",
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

describe("product allowlist", () => {
  it("ignores a subscription for a product this app does not sell as Pro", async () => {
    h.unwrap.mockReturnValue(subscriptionEvent({ product_id: "prod_something_else" }));

    const res = await route.POST(signed("{}"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true, ignored: true });
    // The owner lookup runs first to tell a non-Pro subscription on a linked
    // customer (ignored) apart from a plan change on the account's own current
    // subscription (which must be able to downgrade it), but no plan write runs.
    expect(h.db.users.getByCustomer).toHaveBeenCalledWith("cus_1");
    expect(h.db.users.applyPlan).not.toHaveBeenCalled();
    expect(h.db.billing.recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventId: "wh_1",
        eventType: "subscription.active",
        outcome: "ignored_product",
        subscriptionId: "sub_1",
      })
    );
  });

  it("downgrades the account's own subscription when it moves to a non-Pro product", async () => {
    h.db.users.getByCustomer.mockResolvedValue({ ...ownerA, dodoSubscriptionId: "sub_1" });
    h.unwrap.mockReturnValue(subscriptionEvent({ product_id: "prod_other" }));

    const res = await route.POST(signed("{}"));

    expect(await res.json()).toEqual({ received: true });
    expect(h.db.users.applyPlan).toHaveBeenCalledWith(
      expect.objectContaining({ plan: "free", clerkId: "user_a", dodoSubscriptionId: "sub_1" })
    );
  });

  it("never lets a different non-Pro subscription on the same customer revoke Pro", async () => {
    h.db.users.getByCustomer.mockResolvedValue({ ...ownerA, dodoSubscriptionId: "sub_pro" });
    h.unwrap.mockReturnValue(
      subscriptionEvent({ product_id: "prod_other", subscription_id: "sub_other" })
    );

    const res = await route.POST(signed("{}"));

    expect(await res.json()).toEqual({ received: true, ignored: true });
    expect(h.db.users.applyPlan).not.toHaveBeenCalled();
  });

  it("ignores a subscription snapshot with no product id", async () => {
    h.unwrap.mockReturnValue(subscriptionEvent({ product_id: undefined }));

    const res = await route.POST(signed("{}"));

    expect(await res.json()).toEqual({ received: true, ignored: true });
    expect(h.db.users.applyPlan).not.toHaveBeenCalled();
  });

  it("accepts the configured annual Pro product too", async () => {
    process.env.DODO_PRO_YEARLY_PRODUCT_ID = "prod_pro_year";
    h.db.users.getByCustomer.mockResolvedValue(ownerA);
    h.unwrap.mockReturnValue(subscriptionEvent({ product_id: "prod_pro_year" }));

    await route.POST(signed("{}"));

    expect(h.db.users.applyPlan).toHaveBeenCalledWith(
      expect.objectContaining({ dodoSubscriptionId: "sub_1" })
    );
  });

  it("names missing Pro product configuration as billing_unavailable", async () => {
    delete process.env.DODO_PRO_PRODUCT_ID;
    h.unwrap.mockReturnValue(subscriptionEvent());

    const res = await route.POST(signed("{}"));

    expect(res.status).toBe(503);
    expect((await res.json()).error).toBe("billing_unavailable");
    expect(h.db.users.applyPlan).not.toHaveBeenCalled();
  });
});

describe("event-id dedupe and mutation outcomes", () => {
  it("acknowledges a duplicate event without re-applying or re-tracking", async () => {
    h.db.users.getByCustomer.mockResolvedValue(ownerA);
    h.db.users.applyPlan.mockResolvedValue("duplicate");
    h.unwrap.mockReturnValue(subscriptionEvent());

    const res = await route.POST(signed("{}"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true, duplicate: true });
  });

  it("acknowledges a conflicting subscription id without mirroring it twice", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.db.users.getByCustomer.mockResolvedValue(ownerA);
    h.db.users.applyPlan.mockResolvedValue("conflict");
    h.unwrap.mockReturnValue(subscriptionEvent());

    const res = await route.POST(signed("{}"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true, conflict: true });
  });

  it("records unmatched subscription deliveries in the ledger", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.unwrap.mockReturnValue(subscriptionEvent());

    const res = await route.POST(signed("{}"));

    expect(await res.json()).toEqual({ received: true, unmatched: true });
    expect(h.db.billing.recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventId: "wh_1",
        eventType: "subscription.active",
        outcome: "unmatched",
        customerId: "cus_1",
        subscriptionId: "sub_1",
      })
    );
    expect(h.db.users.applyPlan).not.toHaveBeenCalled();
  });

  it("records pre-check stale deliveries in the ledger", async () => {
    h.db.users.getByCustomer.mockResolvedValue({
      ...ownerA,
      planEventAt: new Date("2026-11-02T00:00:00.000Z"),
    });
    h.unwrap.mockReturnValue(subscriptionEvent());

    const res = await route.POST(signed("{}"));

    expect(await res.json()).toEqual({ received: true, stale: true });
    expect(h.db.billing.recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventId: "wh_1", outcome: "stale", ownerClerkId: "user_a" })
    );
    expect(h.db.users.applyPlan).not.toHaveBeenCalled();
  });

  it("derives a deterministic event id when webhook-id is absent", async () => {
    h.db.users.getByCustomer.mockResolvedValue(ownerA);
    h.unwrap.mockReturnValue(subscriptionEvent());
    const raw = "{}";
    const req = new Request("http://x/api/billing/webhook", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "webhook-timestamp": "1762000000",
        "webhook-signature": "v1,stub",
      },
      body: raw,
    });

    const res = await route.POST(req);

    expect(res.status).toBe(200);
    const arg = h.db.users.applyPlan.mock.calls[0]![0] as { eventId: string };
    expect(arg.eventId).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it("rejects an oversized body before signature verification", async () => {
    const res = await route.POST(signed("x".repeat(1_000_001)));

    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "payload_too_large" });
    expect(h.unwrap).not.toHaveBeenCalled();
  });

  it("stops reading an oversized chunked stream at the cap", async () => {
    let pulls = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        if (pulls > 30) controller.close();
        else controller.enqueue(new Uint8Array(100_000).fill(120));
      },
    });
    const req = new Request("http://x/api/billing/webhook", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "webhook-id": "wh_big",
        "webhook-timestamp": "1762000000",
        "webhook-signature": "v1,stub",
      },
      body: stream,
      duplex: "half",
    } as RequestInit & { duplex: "half" });

    const res = await route.POST(req);

    expect(res.status).toBe(413);
    expect(await res.json()).toEqual({ error: "payload_too_large" });
    expect(h.unwrap).not.toHaveBeenCalled();
    // At most a couple of buffered chunks past the 1 MB cap, never the rest.
    expect(pulls).toBeLessThan(30);
  });

  it("rejects an oversized declared content-length before reading the body", async () => {
    const req = new Request("http://x/api/billing/webhook", {
      method: "POST",
      headers: { "content-length": "1000001" },
    });

    const res = await route.POST(req);

    expect(res.status).toBe(413);
    expect(h.unwrap).not.toHaveBeenCalled();
  });
});

const refundEvent = (type = "refund.succeeded", overrides: Record<string, unknown> = {}) => ({
  type,
  timestamp: "2026-11-03T10:00:00.000Z",
  data: {
    refund_id: "ref_1",
    payment_id: "pay_1",
    customer: { customer_id: "cus_1" },
    amount: 999,
    currency: "USD",
    status: "succeeded",
    metadata: {},
    ...overrides,
  },
});

describe("refunds", () => {
  it("places a scoped entitlement hold on a succeeded refund", async () => {
    h.db.users.getByCustomer.mockResolvedValue({ ...ownerA, dodoSubscriptionId: "sub_1" });
    h.unwrap.mockReturnValue(refundEvent());

    const res = await route.POST(signed("{}"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true });
    expect(h.db.users.applyPlan).not.toHaveBeenCalled();
    expect(h.db.billing.applyHold).toHaveBeenCalledWith({
      eventId: "wh_1",
      eventType: "refund.succeeded",
      eventAt: new Date("2026-11-03T10:00:00.000Z"),
      clerkId: "user_a",
      kind: "refund",
      action: "hold",
      holdRef: "ref_1",
      subscriptionId: "sub_1",
      customerId: "cus_1",
      paymentId: "pay_1",
      refundId: "ref_1",
      amount: 999,
      currency: "USD",
    });
  });

  it("acknowledges a duplicate refund delivery", async () => {
    h.db.users.getByCustomer.mockResolvedValue(ownerA);
    h.db.billing.applyHold.mockResolvedValue("duplicate");
    h.unwrap.mockReturnValue(refundEvent());

    const res = await route.POST(signed("{}"));

    expect(await res.json()).toEqual({ received: true, duplicate: true });
  });

  it("records an unmatched refund without holding anyone", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.unwrap.mockReturnValue(refundEvent());

    const res = await route.POST(signed("{}"));

    expect(await res.json()).toEqual({ received: true, unmatched: true });
    expect(h.db.billing.applyHold).not.toHaveBeenCalled();
    expect(h.db.billing.recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: "unmatched", refundId: "ref_1", paymentId: "pay_1" })
    );
  });

  it("leaves entitlement alone and audits a failed refund", async () => {
    h.unwrap.mockReturnValue(refundEvent("refund.failed", { status: "failed" }));

    const res = await route.POST(signed("{}"));

    expect(await res.json()).toEqual({ received: true });
    expect(h.db.billing.applyHold).not.toHaveBeenCalled();
    expect(h.db.users.applyPlan).not.toHaveBeenCalled();
    expect(h.db.billing.recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: "refund_failed", refundId: "ref_1" })
    );
  });

  it("fails the delivery when the hold write throws so Dodo retries", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.db.users.getByCustomer.mockResolvedValue(ownerA);
    h.db.billing.applyHold.mockRejectedValue(new Error("convex down"));
    h.unwrap.mockReturnValue(refundEvent());

    const res = await route.POST(signed("{}"));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "update_failed" });
  });
});

describe("refund subscription scoping", () => {
  it("scopes the hold to the refunded payment's subscription, not a newer one", async () => {
    h.db.users.getByCustomer.mockResolvedValue({
      ...ownerA,
      dodoSubscriptionId: "sub_new",
    });
    h.retrieve.mockResolvedValue({
      payment_id: "pay_1",
      customer: { customer_id: "cus_1" },
      subscription_id: "sub_old",
    });
    h.unwrap.mockReturnValue(refundEvent());

    const res = await route.POST(signed("{}"));

    expect(res.status).toBe(200);
    expect(h.retrieve).toHaveBeenCalledWith("pay_1");
    expect(h.db.billing.applyHold).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "refund", subscriptionId: "sub_old" })
    );
  });

  it("falls back to the account's current subscription if the lookup fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    h.db.users.getByCustomer.mockResolvedValue({
      ...ownerA,
      dodoSubscriptionId: "sub_current",
    });
    h.retrieve.mockRejectedValue(new Error("timeout"));
    h.unwrap.mockReturnValue(refundEvent());

    const res = await route.POST(signed("{}"));

    expect(res.status).toBe(200);
    expect(h.db.billing.applyHold).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "refund", subscriptionId: "sub_current" })
    );
  });
});

describe("dispute ordering", () => {
  beforeEach(() => {
    h.retrieve.mockResolvedValue(disputePayment);
  });

  it("acknowledges a late hold after a recorded resolution as stale", async () => {
    h.db.users.getByCustomer.mockResolvedValue(ownerA);
    h.db.billing.applyHold.mockResolvedValue("stale");
    h.unwrap.mockReturnValue(disputeEvent("dispute.challenged"));

    const res = await route.POST(signed("{}"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true, stale: true });
  });
});

const disputeEvent = (type: string, overrides: Record<string, unknown> = {}) => ({
  type,
  timestamp: "2026-11-04T10:00:00.000Z",
  data: {
    dispute_id: "dsp_1",
    payment_id: "pay_1",
    amount: "999",
    currency: "USD",
    ...overrides,
  },
});

const disputePayment = {
  payment_id: "pay_1",
  customer: { customer_id: "cus_1" },
  subscription_id: "sub_1",
};

describe("disputes", () => {
  beforeEach(() => {
    h.retrieve.mockResolvedValue(disputePayment);
  });

  for (const type of ["dispute.opened", "dispute.challenged", "dispute.lost", "dispute.accepted"]) {
    it(`holds entitlement on ${type}`, async () => {
      h.db.users.getByCustomer.mockResolvedValue(ownerA);
      h.unwrap.mockReturnValue(disputeEvent(type));

      const res = await route.POST(signed("{}"));

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ received: true });
      expect(h.db.users.applyPlan).not.toHaveBeenCalled();
      expect(h.retrieve).toHaveBeenCalledWith("pay_1");
      expect(h.db.billing.applyHold).toHaveBeenCalledWith(
        expect.objectContaining({
          eventId: "wh_1",
          eventType: type,
          clerkId: "user_a",
          kind: "dispute",
          action: "hold",
          holdRef: "dsp_1",
          subscriptionId: "sub_1",
          paymentId: "pay_1",
          disputeId: "dsp_1",
          amount: 999,
          currency: "USD",
        })
      );
    });
  }

  for (const type of ["dispute.won", "dispute.expired", "dispute.cancelled"]) {
    it(`releases the hold on ${type}`, async () => {
      h.db.users.getByCustomer.mockResolvedValue(ownerA);
      h.unwrap.mockReturnValue(disputeEvent(type));

      const res = await route.POST(signed("{}"));

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ received: true });
      expect(h.db.billing.applyHold).toHaveBeenCalledWith(
        expect.objectContaining({ eventType: type, action: "release", holdRef: "dsp_1" })
      );
    });
  }

  it("falls back to the subscription owner when the customer is not linked", async () => {
    h.db.users.getByCustomer.mockResolvedValue(null);
    h.db.users.getBySubscription.mockResolvedValue({ ...ownerA, clerkId: "user_c" });
    h.unwrap.mockReturnValue(disputeEvent("dispute.opened"));

    await route.POST(signed("{}"));

    expect(h.db.users.getBySubscription).toHaveBeenCalledWith("sub_1");
    expect(h.db.billing.applyHold).toHaveBeenCalledWith(
      expect.objectContaining({ clerkId: "user_c", action: "hold" })
    );
  });

  it("acknowledges unmatched disputes with an audit row", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.unwrap.mockReturnValue(disputeEvent("dispute.opened"));

    const res = await route.POST(signed("{}"));

    expect(await res.json()).toEqual({ received: true, unmatched: true });
    expect(h.db.billing.applyHold).not.toHaveBeenCalled();
    expect(h.db.billing.recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: "unmatched", disputeId: "dsp_1", paymentId: "pay_1" })
    );
  });

  it("acknowledges a payment Dodo says does not exist", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.retrieve.mockRejectedValue(Object.assign(new Error("not found"), { status: 404 }));
    h.unwrap.mockReturnValue(disputeEvent("dispute.opened"));

    const res = await route.POST(signed("{}"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true, unmatched: true });
    expect(h.db.billing.applyHold).not.toHaveBeenCalled();
  });

  it("returns 500 on a transient payment lookup failure so Dodo retries", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.retrieve.mockRejectedValue(new Error("timeout"));
    h.unwrap.mockReturnValue(disputeEvent("dispute.opened"));

    const res = await route.POST(signed("{}"));

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "lookup_failed" });
    expect(h.db.billing.applyHold).not.toHaveBeenCalled();
  });

  it("audits an unknown dispute event type without guessing an action", async () => {
    h.unwrap.mockReturnValue(disputeEvent("dispute.future_status"));

    const res = await route.POST(signed("{}"));

    expect(await res.json()).toEqual({ received: true });
    expect(h.retrieve).not.toHaveBeenCalled();
    expect(h.db.billing.applyHold).not.toHaveBeenCalled();
    expect(h.db.billing.recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: "ignored_unknown_event", disputeId: "dsp_1" })
    );
  });
});

describe("observed payment events", () => {
  it("records a payment event in the audit ledger without touching entitlement", async () => {
    h.db.users.getByCustomer.mockResolvedValue(ownerA);
    h.unwrap.mockReturnValue({
      type: "payment.succeeded",
      timestamp: "2026-11-02T10:00:00.000Z",
      data: {
        payment_id: "pay_9",
        customer: { customer_id: "cus_1" },
        subscription_id: "sub_1",
        total_amount: 1999,
        currency: "USD",
      },
    });

    const res = await route.POST(signed("{}"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true });
    expect(h.db.users.applyPlan).not.toHaveBeenCalled();
    expect(h.db.billing.recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventId: "wh_1",
        eventType: "payment.succeeded",
        outcome: "payment_observed",
        ownerClerkId: "user_a",
        paymentId: "pay_9",
        subscriptionId: "sub_1",
        amount: 1999,
        currency: "USD",
      })
    );
  });

  it("records a redelivered payment as duplicate", async () => {
    h.unwrap.mockReturnValue({
      type: "payment.succeeded",
      data: { payment_id: "pay_9", customer: { customer_id: "cus_1" } },
    });
    h.db.billing.recordEvent.mockResolvedValue("duplicate");

    const res = await route.POST(signed("{}"));

    expect(await res.json()).toEqual({ received: true, duplicate: true });
  });

  it("still acknowledges when the audit ledger write fails", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    h.unwrap.mockReturnValue({ type: "payment.succeeded" });
    h.db.billing.recordEvent.mockRejectedValue(new Error("ledger down"));

    const res = await route.POST(signed("{}"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true });
  });
});
