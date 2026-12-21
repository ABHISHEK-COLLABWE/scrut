/**
 * Payment-dedupe primitives: idempotency key derivation and the live
 * paid/pending gate that closes the webhook-lag window at checkout-mint time.
 *
 * These tests never touch the network — the gate is called with a stubbed
 * client whose `payments.list` is an async generator, mirroring the SDK's
 * `AsyncIterable` page.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkoutIdempotencyKey,
  customerIdempotencyKey,
  recentPaymentGate,
  type RecentPaymentGate,
} from "../apps/web/src/lib/billing.js";

type PaymentLike = { payment_id: string; status?: string | null };
type GateClient = Parameters<typeof recentPaymentGate>[0];

/** A client whose payments list yields the given payments, then stops. */
const clientWith = (payments: PaymentLike[]): GateClient =>
  ({
    payments: {
      list: (): AsyncIterable<PaymentLike> =>
        (async function* () {
          yield* payments;
        })(),
    },
  }) as unknown as GateClient;

describe("checkout idempotency keys", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("is stable per press id and forks per interval and per account", () => {
    const requestId = "11111111-2222-3333-4444-555555555555";
    const month = checkoutIdempotencyKey({
      requestId,
      ownerId: "clerk_a",
      interval: "month",
    });
    // Same account + press reuses one mint; header-format case is normalized.
    expect(
      checkoutIdempotencyKey({
        requestId: requestId.toUpperCase(),
        ownerId: "clerk_a",
        interval: "month",
      })
    ).toBe(month);
    // A different account MUST NOT share Dodo's idempotency cache entry: a
    // colliding request id from another user must never replay a checkout.
    expect(
      checkoutIdempotencyKey({
        requestId,
        ownerId: "clerk_zzzz",
        interval: "month",
      })
    ).not.toBe(month);
    expect(
      checkoutIdempotencyKey({
        requestId,
        ownerId: "clerk_a",
        interval: "year",
      })
    ).not.toBe(month);
  });

  it("buckets press-less requests so a deployment replay reuses one mint", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-30T12:03:00Z"));
    const first = checkoutIdempotencyKey({ ownerId: "clerk_a", interval: "month" });
    expect(checkoutIdempotencyKey({ ownerId: "clerk_a", interval: "month" })).toBe(first);
    // Same moment from another account must not share the bucket.
    expect(checkoutIdempotencyKey({ ownerId: "clerk_b", interval: "month" })).not.toBe(first);
    // And a bucket from a different 5-minute window differs, so a user who
    // cancelled and came back later mints a fresh session.
    vi.setSystemTime(new Date("2026-10-30T12:09:00Z"));
    const later = checkoutIdempotencyKey({ ownerId: "clerk_a", interval: "month" });
    expect(later).not.toBe(first);
  });

  it("keys the customer mint to the account", () => {
    expect(customerIdempotencyKey("clerk_a")).toBe(customerIdempotencyKey("clerk_a"));
    expect(customerIdempotencyKey("clerk_a")).not.toBe(customerIdempotencyKey("clerk_b"));
  });
});

describe("recentPaymentGate", () => {
  const productId = "pr_product_1";

  it("blocks a fresh succeeded payment so the webhook lag cannot double-bill", async () => {
    const gate = await recentPaymentGate(
      clientWith([{ payment_id: "pay_1", status: "succeeded" }]),
      "cus_1",
      productId
    );
    expect(gate).toEqual({ kind: "paid", paymentId: "pay_1" });
  });

  it("blocks while a payment is in mid-course", async () => {
    for (const status of ["processing", "requires_customer_action", "partially_captured"]) {
      const gate: RecentPaymentGate | null = await recentPaymentGate(
        clientWith([{ payment_id: "pay_1", status }]),
        "cus_1",
        productId
      );
      expect(gate).toEqual({ kind: "pending", paymentId: "pay_1", status });
    }
  });

  it("lets failed and cancelled payments through", async () => {
    for (const status of ["failed", "cancelled"]) {
      expect(
        await recentPaymentGate(
          clientWith([{ payment_id: "pay_1", status }]),
          "cus_1",
          productId
        )
      ).toBeNull();
    }
  });

  it("ignores a missing status", async () => {
    expect(
      await recentPaymentGate(
        clientWith([{ payment_id: "pay_1", status: null }]),
        "cus_1",
        productId
      )
    ).toBeNull();
  });

  it("checks every Pro product so payment on the other interval still blocks", async () => {
    const seen: string[] = [];
    const client = {
      payments: {
        list: (params: { product_id?: string }) => {
          seen.push(params.product_id ?? "");
          return (async function* () {
            if (params.product_id === "pr_year") {
              yield { payment_id: "pay_year", status: "succeeded" };
            }
          })();
        },
      },
    } as unknown as GateClient;

    const gate = await recentPaymentGate(client, "cus_1", ["pr_month", "pr_year"]);

    expect(gate).toEqual({ kind: "paid", paymentId: "pay_year" });
    expect(seen).toEqual(["pr_month", "pr_year"]);
  });

  it("keeps a pending payment found when another product query fails", async () => {
    const spy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const client = {
      payments: {
        list: (params: { product_id?: string }) => {
          if (params.product_id === "pr_year") throw new Error("partial outage");
          return (async function* () {
            yield { payment_id: "pay_1", status: "processing" };
          })();
        },
      },
    } as unknown as GateClient;

    const gate = await recentPaymentGate(client, "cus_1", ["pr_month", "pr_year"]);

    expect(gate).toEqual({ kind: "pending", paymentId: "pay_1", status: "processing" });
    spy.mockRestore();
  });

  it("fails open when Dodo is unreachable — availability beats certainty", async () => {
    const throwing = {
      payments: {
        list: () => {
          throw new Error("network down");
        },
      },
    } as unknown as GateClient;
    expect(await recentPaymentGate(throwing, "cus_1", productId)).toBeNull();
  });
});
