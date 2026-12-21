import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as BillingLib from "../apps/web/src/lib/billing.js";

/**
 * Checkout, portal and entitlement-gate hardening.
 *
 * Checkout is the only route that mints a payable Dodo session, and the portal
 * is the only route that opens a customer's billing details. Both must fail
 * closed on account status / identity conflicts, carry account-scoped
 * idempotency keys, and stay rate-limited per account.
 */

const h = vi.hoisted(() => {
  const state = {
    ownerId: null as string | null,
    client: null as unknown,
  };
  return {
    state,
    getByClerk: vi.fn(),
    claimCustomer: vi.fn(),
    clearCustomer: vi.fn(),
    ensureUser: vi.fn(async () => {}),
    trackFunnel: vi.fn(),
    arcjetGuard: vi.fn(async () => null as Response | null),
  };
});

vi.mock("@scrut/db", () => ({
  data: {
    users: {
      getByClerk: h.getByClerk,
      claimCustomer: h.claimCustomer,
      clearCustomer: h.clearCustomer,
    },
  },
}));

vi.mock("@/lib/auth", () => ({
  getOwnerId: async () => h.state.ownerId,
  ensureUser: h.ensureUser,
}));

vi.mock("@/lib/billing", async () => {
  const actual = await vi.importActual<typeof BillingLib>("@/lib/billing");
  return {
    ...actual,
    billingClient: () => h.state.client,
  };
});

vi.mock("@/lib/arcjet", () => ({ arcjetGuard: h.arcjetGuard }));
vi.mock("@/lib/funnel", () => ({ trackFunnel: h.trackFunnel }));

const checkoutRoute = await import("../apps/web/src/app/api/billing/checkout/route");
const portalRoute = await import("../apps/web/src/app/api/billing/portal/route");
const billing = await import("../apps/web/src/lib/billing");

let savedMonthProduct: string | undefined;
let savedYearProduct: string | undefined;
let ownerSeq = 0;

function nextOwner(prefix = "clerk_checkout"): string {
  ownerSeq += 1;
  return `${prefix}_${ownerSeq}`;
}

function makeClient() {
  const paymentsList = vi.fn(() => (async function* () {})());
  return {
    customers: {
      create: vi.fn().mockResolvedValue({ customer_id: "cus_new" }),
      customerPortal: {
        create: vi.fn().mockResolvedValue({ link: "https://pay.dodo.test/portal" }),
      },
    },
    checkoutSessions: {
      create: vi
        .fn()
        .mockResolvedValue({ checkout_url: "https://pay.dodo.test/checkout" }),
    },
    payments: { list: paymentsList },
  };
}

type MockClient = ReturnType<typeof makeClient>;

function userRow(clerkId: string, overrides: Record<string, unknown> = {}) {
  return {
    clerkId,
    email: "engineer@example.com",
    firstName: "Ada",
    lastName: "Lovelace",
    plan: "free",
    planStatus: "inactive",
    planRenewsAt: null as Date | null,
    planEventAt: null as Date | null,
    dodoCustomerId: null as string | null,
    dodoSubscriptionId: null as string | null,
    accountStatus: "active",
    billingHold: null,
    billingHoldSubscriptionId: null,
    billingHoldAt: null,
    ...overrides,
  };
}

function post(body?: unknown): Request {
  return new Request("http://x/api/billing/checkout", {
    method: "POST",
    headers: { "content-type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

beforeEach(() => {
  savedMonthProduct = process.env.DODO_PRO_PRODUCT_ID;
  savedYearProduct = process.env.DODO_PRO_YEARLY_PRODUCT_ID;
  process.env.DODO_PRO_PRODUCT_ID = "prod_pro_month";
  delete process.env.DODO_PRO_YEARLY_PRODUCT_ID;

  h.state.ownerId = null;
  h.state.client = makeClient();
  h.getByClerk.mockReset().mockResolvedValue(null);
  h.claimCustomer.mockReset().mockResolvedValue({ linked: "cus_new", conflict: false });
  h.clearCustomer.mockReset().mockResolvedValue(true);
  h.ensureUser.mockClear();
  h.trackFunnel.mockClear();
  h.arcjetGuard.mockReset().mockResolvedValue(null);
});

afterEach(() => {
  if (savedMonthProduct === undefined) delete process.env.DODO_PRO_PRODUCT_ID;
  else process.env.DODO_PRO_PRODUCT_ID = savedMonthProduct;
  if (savedYearProduct === undefined) delete process.env.DODO_PRO_YEARLY_PRODUCT_ID;
  else process.env.DODO_PRO_YEARLY_PRODUCT_ID = savedYearProduct;
});

describe("entitlement checks with account status and holds", () => {
  const pro = {
    plan: "pro",
    planStatus: "active",
    planRenewsAt: null,
    accountStatus: "active",
    billingHold: null,
    billingHoldSubscriptionId: null,
    dodoSubscriptionId: "sub_1",
  };

  it("grants Pro to an eligible active subscriber", () => {
    expect(billing.isProRow(pro)).toBe(true);
    // Absent status/hold fields mean eligible/unheld (legacy rows/tests).
    expect(
      billing.isProRow({ plan: "pro", planStatus: "active", planRenewsAt: null })
    ).toBe(true);
  });

  it("cuts Pro for suspended and disabled accounts even when the plan is active", () => {
    expect(billing.isProRow({ ...pro, accountStatus: "suspended" })).toBe(false);
    expect(billing.isProRow({ ...pro, accountStatus: "disabled" })).toBe(false);
    expect(billing.accountEligible({ accountStatus: "suspended" })).toBe(false);
    expect(billing.accountEligible({ accountStatus: "active" })).toBe(true);
    expect(billing.accountEligible({})).toBe(true);
  });

  it("cuts Pro while a refund or dispute hold is scoped to the current subscription", () => {
    expect(
      billing.isProRow({
        ...pro,
        billingHold: "dispute",
        billingHoldSubscriptionId: "sub_1",
      })
    ).toBe(false);
    expect(
      billing.isProRow({
        ...pro,
        billingHold: "refund",
        billingHoldSubscriptionId: "sub_1",
      })
    ).toBe(false);
    // An unscoped hold blocks defensively until released.
    expect(billing.isProRow({ ...pro, billingHold: "refund" })).toBe(false);
  });

  it("does not let a hold recorded against an old subscription block a new one", () => {
    expect(
      billing.isProRow({
        ...pro,
        dodoSubscriptionId: "sub_new",
        billingHold: "refund",
        billingHoldSubscriptionId: "sub_old",
      })
    ).toBe(true);
  });
});

describe("subscription status mapping", () => {
  const now = Date.parse("2026-11-15T00:00:00.000Z");

  it("keeps Pro for active and past_due (dunning grace)", () => {
    expect(billing.hasProAccess("active", null, now)).toBe(true);
    expect(billing.hasProAccess("past_due", new Date(now + 86_400_000), now)).toBe(true);
  });

  it("keeps cancelled Pro only until the paid period ends", () => {
    expect(billing.hasProAccess("cancelled", new Date(now + 1), now)).toBe(true);
    expect(billing.hasProAccess("cancelled", new Date(now), now)).toBe(false);
    expect(billing.hasProAccess("cancelled", new Date(now - 1), now)).toBe(false);
    expect(billing.hasProAccess("cancelled", null, now)).toBe(false);
  });

  it.each(["expired", "failed", "on_hold", "paused", "pending", "inactive"])(
    "treats %s as free",
    (status) => {
      expect(billing.hasProAccess(status, new Date(now + 86_400_000), now)).toBe(false);
    }
  );

  it("translates a Dodo snapshot into plan columns", () => {
    const active = billing.planFieldsFor(
      { status: "active", next_billing_date: "2026-12-15T00:00:00.000Z" },
      now
    );
    expect(active).toEqual({
      plan: "pro",
      planStatus: "active",
      planRenewsAt: new Date("2026-12-15T00:00:00.000Z"),
      pro: true,
    });
    const lapsed = billing.planFieldsFor(
      { status: "cancelled", next_billing_date: "2026-11-01T00:00:00.000Z" },
      now
    );
    expect(lapsed.plan).toBe("free");
    expect(lapsed.pro).toBe(false);
    const badDate = billing.planFieldsFor(
      { status: "cancelled", next_billing_date: "not-a-date" },
      now
    );
    expect(badDate.planRenewsAt).toBeNull();
    expect(badDate.plan).toBe("free");
  });
});

describe("POST /api/billing/checkout", () => {
  it("requires a signed-in owner before reading or minting anything", async () => {
    h.state.ownerId = null;

    const res = await checkoutRoute.POST(post({ interval: "month" }));

    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe("unauthorized");
    expect(h.getByClerk).not.toHaveBeenCalled();
    expect(h.claimCustomer).not.toHaveBeenCalled();
    expect((h.state.client as MockClient).checkoutSessions.create).not.toHaveBeenCalled();
  });

  it("rate-limits checkout attempts per account before minting", async () => {
    const owner = nextOwner("clerk_checkout_rl");
    h.state.ownerId = owner;
    h.getByClerk.mockResolvedValue(userRow(owner, { dodoCustomerId: "cus_linked" }));
    const client = h.state.client as MockClient;

    for (let i = 0; i < 5; i += 1) {
      const ok = await checkoutRoute.POST(post({ interval: "month" }));
      expect(ok.status).toBe(200);
    }
    const blocked = await checkoutRoute.POST(post({ interval: "month" }));

    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
    expect(client.checkoutSessions.create).toHaveBeenCalledTimes(5);
  });

  it("rejects an unknown interval instead of silently coercing it", async () => {
    const owner = nextOwner();
    h.state.ownerId = owner;
    h.getByClerk.mockResolvedValue(userRow(owner));

    const res = await checkoutRoute.POST(post({ interval: "lifetime" }));

    expect(res.status).toBe(400);
    expect((await res.json()).error).toBe("invalid_interval");
    expect((h.state.client as MockClient).customers.create).not.toHaveBeenCalled();
  });

  it("blocks suspended accounts before minting a customer or checkout", async () => {
    const owner = nextOwner();
    h.state.ownerId = owner;
    h.getByClerk.mockResolvedValue(userRow(owner, { accountStatus: "suspended" }));

    const res = await checkoutRoute.POST(post({ interval: "month" }));

    expect(res.status).toBe(403);
    expect((await res.json()).error).toBe("account_suspended");
    expect((h.state.client as MockClient).customers.create).not.toHaveBeenCalled();
    expect(h.claimCustomer).not.toHaveBeenCalled();
    expect(
      (h.state.client as MockClient).checkoutSessions.create
    ).not.toHaveBeenCalled();
  });

  it("fails closed when the minted customer is already linked to another account", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const owner = nextOwner();
    h.state.ownerId = owner;
    h.getByClerk.mockResolvedValue(userRow(owner));
    h.claimCustomer.mockResolvedValue({ linked: null, conflict: true });

    const res = await checkoutRoute.POST(post({ interval: "month" }));

    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("billing_conflict");
    expect(h.claimCustomer).toHaveBeenCalledWith(owner, "cus_new");
    expect(
      (h.state.client as MockClient).checkoutSessions.create
    ).not.toHaveBeenCalled();
    expect(h.trackFunnel).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("starts a checkout with account-scoped idempotency keys and returns the URL", async () => {
    const owner = nextOwner();
    const requestId = "11111111-2222-3333-4444-555555555555";
    h.state.ownerId = owner;
    h.getByClerk.mockResolvedValue(userRow(owner));
    h.claimCustomer.mockResolvedValue({ linked: "cus_new", conflict: false });
    const client = h.state.client as MockClient;

    const res = await checkoutRoute.POST(post({ interval: "month", requestId }));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: "https://pay.dodo.test/checkout" });
    expect(client.customers.create).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "engineer@example.com",
        metadata: { clerk_user_id: owner, interval: "month" },
      }),
      { idempotencyKey: billing.customerIdempotencyKey(owner) }
    );
    const expectedMint = billing.checkoutIdempotencyKey({
      requestId,
      ownerId: owner,
      interval: "month",
    });
    expect(client.checkoutSessions.create).toHaveBeenCalledWith(
      expect.objectContaining({
        product_cart: [{ product_id: "prod_pro_month", quantity: 1 }],
        customer: { customer_id: "cus_new" },
        metadata: { clerk_user_id: owner, intent: expectedMint },
      }),
      { idempotencyKey: expectedMint }
    );
    expect(h.trackFunnel).toHaveBeenCalledWith("checkout_started", {
      ownerId: owner,
      props: { interval: "month" },
    });
  });

  it("blocks a fresh succeeded payment when the webhook has not landed yet", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const owner = nextOwner();
    h.state.ownerId = owner;
    h.getByClerk.mockResolvedValue(userRow(owner, { dodoCustomerId: "cus_linked" }));
    const client = h.state.client as MockClient;
    client.payments.list.mockReturnValue(
      (async function* () {
        yield { payment_id: "pay_paid", status: "succeeded" };
      })()
    );

    const res = await checkoutRoute.POST(post({ interval: "month" }));

    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("already_pro");
    expect(client.checkoutSessions.create).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("blocks a fresh payment on the other interval before its webhook lands", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    process.env.DODO_PRO_YEARLY_PRODUCT_ID = "prod_pro_year";
    const owner = nextOwner();
    h.state.ownerId = owner;
    h.getByClerk.mockResolvedValue(userRow(owner, { dodoCustomerId: "cus_linked" }));
    const client = h.state.client as MockClient;
    const queried: string[] = [];
    client.payments.list.mockImplementation((params: { product_id?: string }) => {
      queried.push(params.product_id ?? "");
      return (async function* () {
        if (params.product_id === "prod_pro_year") {
          yield { payment_id: "pay_year", status: "succeeded" };
        }
      })();
    });

    const res = await checkoutRoute.POST(post({ interval: "month" }));

    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("already_pro");
    expect(queried).toEqual(["prod_pro_month", "prod_pro_year"]);
    expect(client.checkoutSessions.create).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("returns 409 for an account that is already Pro", async () => {
    const owner = nextOwner();
    h.state.ownerId = owner;
    h.getByClerk.mockResolvedValue(
      userRow(owner, {
        plan: "pro",
        planStatus: "active",
        dodoCustomerId: "cus_1",
        dodoSubscriptionId: "sub_1",
      })
    );

    const res = await checkoutRoute.POST(post({ interval: "month" }));

    expect(res.status).toBe(409);
    expect((await res.json()).error).toBe("already_pro");
    expect((h.state.client as MockClient).checkoutSessions.create).not.toHaveBeenCalled();
  });
});

describe("POST /api/billing/portal", () => {
  const portalReq = () =>
    new Request("http://x/api/billing/portal", { method: "POST" });

  it("requires a signed-in owner", async () => {
    h.state.ownerId = null;
    const res = await portalRoute.POST(portalReq());
    expect(res.status).toBe(401);
  });

  it("rate-limits portal opens per account", async () => {
    const owner = nextOwner("clerk_portal");
    h.state.ownerId = owner;
    h.getByClerk.mockResolvedValue(userRow(owner, { dodoCustomerId: "cus_1" }));
    const client = h.state.client as MockClient;

    for (let i = 0; i < 10; i += 1) {
      const res = await portalRoute.POST(portalReq());
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ url: "https://pay.dodo.test/portal" });
    }

    const blocked = await portalRoute.POST(portalReq());
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
    expect(client.customers.customerPortal.create).toHaveBeenCalledTimes(10);
    expect(client.customers.customerPortal.create).toHaveBeenCalledWith("cus_1", {
      return_url: expect.stringContaining("/dashboard"),
    });
  });

  it("still lets a suspended customer reach billing to cancel or inspect invoices", async () => {
    const owner = nextOwner("clerk_portal");
    h.state.ownerId = owner;
    h.getByClerk.mockResolvedValue(
      userRow(owner, { dodoCustomerId: "cus_susp", accountStatus: "suspended" })
    );

    const res = await portalRoute.POST(portalReq());

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: "https://pay.dodo.test/portal" });
  });

  it("returns 404 when no Dodo customer is linked", async () => {
    const owner = nextOwner("clerk_portal");
    h.state.ownerId = owner;
    h.getByClerk.mockResolvedValue(userRow(owner));

    const res = await portalRoute.POST(portalReq());

    expect(res.status).toBe(404);
    expect((await res.json()).error).toBe("no_customer");
  });
});
