import { createHmac } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Real signature verification through the shipped route and the Dodo SDK.
 *
 * The other webhook suite pins route ordering with a stubbed verifier; this
 * one drives Standard Webhooks signatures computed independently with
 * node:crypto through the real `billingClient().webhooks.unwrap`. It proves
 * the raw request bytes are what get verified, that the ±5 minute timestamp
 * window is enforced, and that a bad signature never reaches the database.
 */

const KEY_BYTES = Buffer.from("scrut-webhook-test-secret-32-byte!!");
const SECRET = `whsec_${KEY_BYTES.toString("base64")}`;

const h = vi.hoisted(() => ({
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
}));

vi.mock("@scrut/db", () => ({ data: h }));

const saved = {
  apiKey: process.env.DODO_PAYMENTS_API_KEY,
  webhookKey: process.env.DODO_PAYMENTS_WEBHOOK_KEY,
  monthProduct: process.env.DODO_PRO_PRODUCT_ID,
  environment: process.env.DODO_PAYMENTS_ENVIRONMENT,
};

// Distinct env value before billingClient() is ever called, so no other test
// or cached instance can interfere. DODO_PAYMENTS_ENVIRONMENT is left default
// (test_mode).
process.env.DODO_PAYMENTS_API_KEY = "dodo_test_api_key";
process.env.DODO_PAYMENTS_WEBHOOK_KEY = SECRET;
process.env.DODO_PRO_PRODUCT_ID = "prod_pro_month";
delete process.env.DODO_PAYMENTS_ENVIRONMENT;

const route = await import("../apps/web/src/app/api/billing/webhook/route");

afterAll(() => {
  if (saved.apiKey === undefined) delete process.env.DODO_PAYMENTS_API_KEY;
  else process.env.DODO_PAYMENTS_API_KEY = saved.apiKey;
  if (saved.webhookKey === undefined) delete process.env.DODO_PAYMENTS_WEBHOOK_KEY;
  else process.env.DODO_PAYMENTS_WEBHOOK_KEY = saved.webhookKey;
  if (saved.monthProduct === undefined) delete process.env.DODO_PRO_PRODUCT_ID;
  else process.env.DODO_PRO_PRODUCT_ID = saved.monthProduct;
  if (saved.environment === undefined) delete process.env.DODO_PAYMENTS_ENVIRONMENT;
  else process.env.DODO_PAYMENTS_ENVIRONMENT = saved.environment;
});

const SUBSCRIPTION_BODY = JSON.stringify(
  {
    type: "subscription.active",
    timestamp: "2026-11-01T10:00:00.000Z",
    data: {
      status: "active",
      subscription_id: "sub_sig_1",
      product_id: "prod_pro_month",
      customer: { customer_id: "cus_sig_1" },
      metadata: { clerk_user_id: "user_sig" },
      next_billing_date: "2026-12-01T00:00:00.000Z",
    },
  },
  null,
  2
);

function signature(body: string, id: string, timestampSec: number, key = KEY_BYTES): string {
  return createHmac("sha256", key)
    .update(`${id}.${timestampSec}.${body}`)
    .digest("base64");
}

function signedRequest(
  body: string,
  opts: {
    id?: string;
    timestampSec?: number;
    sig?: string;
    key?: Buffer;
  } = {}
): Request {
  const id = opts.id ?? "msg_sig_1";
  const timestampSec = opts.timestampSec ?? Math.floor(Date.now() / 1000);
  const sig = opts.sig ?? signature(body, id, timestampSec, opts.key);
  return new Request("http://x/api/billing/webhook", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "webhook-id": id,
      "webhook-timestamp": String(timestampSec),
      "webhook-signature": `v1,${sig}`,
    },
    body,
  });
}

const owner = {
  clerkId: "user_sig",
  planEventAt: null as Date | null,
  dodoSubscriptionId: null as string | null,
};

beforeEach(() => {
  for (const group of [h.users, h.billing]) {
    for (const fn of Object.values(group)) fn.mockReset();
  }
  h.users.getByCustomer.mockResolvedValue(null);
  h.users.getByClerk.mockResolvedValue(null);
  h.users.getBySubscription.mockResolvedValue(null);
  h.users.applyPlan.mockResolvedValue("applied");
  h.billing.recordEvent.mockResolvedValue("recorded");
  h.billing.applyHold.mockResolvedValue("applied");
});

describe("webhook signature verification (real SDK)", () => {
  it("accepts a correctly signed raw body and applies the plan", async () => {
    h.users.getByCustomer.mockResolvedValue(owner);

    const res = await route.POST(signedRequest(SUBSCRIPTION_BODY));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ received: true });
    // The pretty-printed whitespace is part of the signed bytes; reaching here
    // proves the route verified the raw body, not a re-serialisation.
    expect(h.users.applyPlan).toHaveBeenCalledWith(
      expect.objectContaining({
        clerkId: "user_sig",
        plan: "pro",
        planStatus: "active",
        dodoSubscriptionId: "sub_sig_1",
        eventId: "msg_sig_1",
        eventType: "subscription.active",
      })
    );
  });

  it("rejects a body modified after signing without touching the database", async () => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const timestampSec = Math.floor(Date.now() / 1000);
    const sig = signature(SUBSCRIPTION_BODY, "msg_tamper", timestampSec);
    const tampered = SUBSCRIPTION_BODY.replace("sub_sig_1", "sub_attacker");
    const req = signedRequest(tampered, {
      id: "msg_tamper",
      timestampSec,
      sig,
    });

    const res = await route.POST(req);

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "invalid_signature" });
    expect(h.users.getByCustomer).not.toHaveBeenCalled();
    expect(h.users.applyPlan).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("rejects a signature made with a different key", async () => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const wrongKey = Buffer.from("another-secret-key-that-is-32byte!!");

    const res = await route.POST(signedRequest(SUBSCRIPTION_BODY, { key: wrongKey }));

    expect(res.status).toBe(400);
    expect(h.users.applyPlan).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("rejects a signed delivery older than the 5-minute tolerance", async () => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const staleTimestamp = Math.floor(Date.now() / 1000) - 6 * 60;

    const res = await route.POST(
      signedRequest(SUBSCRIPTION_BODY, { timestampSec: staleTimestamp })
    );

    expect(res.status).toBe(400);
    expect(h.users.applyPlan).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("rejects a signed delivery timestamped too far in the future", async () => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const futureTimestamp = Math.floor(Date.now() / 1000) + 6 * 60;

    const res = await route.POST(
      signedRequest(SUBSCRIPTION_BODY, { timestampSec: futureTimestamp })
    );

    expect(res.status).toBe(400);
    expect(h.users.applyPlan).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("rejects a delivery missing the webhook-id header", async () => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const req = new Request("http://x/api/billing/webhook", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "webhook-timestamp": String(Math.floor(Date.now() / 1000)),
        "webhook-signature": "v1,stub",
      },
      body: SUBSCRIPTION_BODY,
    });

    const res = await route.POST(req);

    expect(res.status).toBe(400);
    expect(h.users.getByCustomer).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
