import { v } from "convex/values";
import type { MutationCtx } from "../_generated/server";
import { internalMutation } from "../_generated/server";

/**
 * Billing event ledger and entitlement holds — server-to-server only.
 *
 * Dodo's subscription events own the `plan` columns (see `users.applyPlan`),
 * while refunds, disputes and payments are recorded here and, when they change
 * what the customer paid for, applied as a scoped hold on the User row:
 *
 *   - a succeeded refund holds entitlement for the subscription it refunded;
 *   - an opened/challenged/lost/accepted dispute holds entitlement until the
 *     dispute is resolved in the merchant's favour (won/expired/cancelled);
 *   - payments, failed refunds and unknown event types are written to the
 *     audit ledger without changing the plan. The subscription snapshot remains
 *     the single writer of `plan` / `planStatus`.
 *
 * Every write is keyed by the Standard Webhooks `webhook-id` in the same
 * serializable mutation as the state change, so a redelivery is a recognized
 * no-op rather than a second transition, and a crash can never leave the dedupe
 * marker without the hold (or the reverse).
 */

const ledgerFields = {
  eventId: v.string(),
  eventType: v.string(),
  eventAt: v.optional(v.number()),
  ownerClerkId: v.optional(v.string()),
  customerId: v.optional(v.string()),
  subscriptionId: v.optional(v.string()),
  paymentId: v.optional(v.string()),
  refundId: v.optional(v.string()),
  disputeId: v.optional(v.string()),
  amount: v.optional(v.number()),
  currency: v.optional(v.string()),
};

/**
 * Record one delivery that does not change entitlement. Returns "duplicate"
 * when this webhook-id was already written by any mutation (plan or ledger).
 */
export const recordEvent = internalMutation({
  args: {
    ...ledgerFields,
    outcome: v.string(),
  },
  handler: async (ctx, a) => {
    const seen = await ctx.db
      .query("billing_webhook_events")
      .withIndex("by_event_id", (q) => q.eq("eventId", a.eventId))
      .unique();
    if (seen) return "duplicate" as const;
    await ctx.db.insert("billing_webhook_events", {
      eventId: a.eventId,
      eventType: a.eventType,
      providerEventAt: a.eventAt,
      receivedAt: Date.now(),
      outcome: a.outcome,
      ownerClerkId: a.ownerClerkId,
      customerId: a.customerId,
      subscriptionId: a.subscriptionId,
      paymentId: a.paymentId,
      refundId: a.refundId,
      disputeId: a.disputeId,
      amount: a.amount,
      currency: a.currency,
    });
    return "recorded" as const;
  },
});

async function recordHoldEvent(
  ctx: MutationCtx,
  a: {
    eventId: string;
    eventType: string;
    eventAt?: number;
    outcome: string;
    ownerClerkId?: string;
    customerId?: string;
    subscriptionId?: string;
    paymentId?: string;
    refundId?: string;
    disputeId?: string;
    amount?: number;
    currency?: string;
  }
): Promise<void> {
  await ctx.db.insert("billing_webhook_events", {
    eventId: a.eventId,
    eventType: a.eventType,
    providerEventAt: a.eventAt,
    receivedAt: Date.now(),
    outcome: a.outcome,
    ownerClerkId: a.ownerClerkId,
    customerId: a.customerId,
    subscriptionId: a.subscriptionId,
    paymentId: a.paymentId,
    refundId: a.refundId,
    disputeId: a.disputeId,
    amount: a.amount,
    currency: a.currency,
  });
}

/**
 * Apply or release an entitlement hold for a refund or dispute.
 *
 * `hold`: entitlement drops until the hold is released or a new subscription
 * supersedes it. `release`: only the matching hold (same kind and provider
 * reference) is cleared, so a dispute resolution cannot accidentally clear an
 * unrelated refund hold, and a stray/out-of-order release is a no-op.
 */
export const applyBillingHold = internalMutation({
  args: {
    ...ledgerFields,
    clerkId: v.string(),
    kind: v.union(v.literal("refund"), v.literal("dispute")),
    action: v.union(v.literal("hold"), v.literal("release")),
    holdRef: v.string(),
  },
  handler: async (ctx, a) => {
    const seen = await ctx.db
      .query("billing_webhook_events")
      .withIndex("by_event_id", (q) => q.eq("eventId", a.eventId))
      .unique();
    if (seen) return "duplicate" as const;

    // Out-of-order dispute deliveries: if a resolution for this dispute was
    // already recorded, a late hold event must not re-lock the account.
    if (a.kind === "dispute" && a.action === "hold" && a.disputeId) {
      const disputeEvents = await ctx.db
        .query("billing_webhook_events")
        .withIndex("by_dispute_id", (q) => q.eq("disputeId", a.disputeId))
        .collect();
      const alreadyResolved = disputeEvents.some(
        (e) => e.outcome === "hold_released" || e.outcome === "hold_unchanged"
      );
      if (alreadyResolved) {
        await recordHoldEvent(ctx, {
          eventId: a.eventId,
          eventType: a.eventType,
          eventAt: a.eventAt,
          outcome: "stale_resolved",
          ownerClerkId: a.clerkId,
          customerId: a.customerId,
          subscriptionId: a.subscriptionId,
          paymentId: a.paymentId,
          refundId: a.refundId,
          disputeId: a.disputeId,
          amount: a.amount,
          currency: a.currency,
        });
        return "stale" as const;
      }
    }

    const row = await ctx.db
      .query("users")
      .withIndex("by_clerk", (q) => q.eq("clerkId", a.clerkId))
      .unique();
    if (!row) {
      await recordHoldEvent(ctx, {
        eventId: a.eventId,
        eventType: a.eventType,
        eventAt: a.eventAt,
        outcome: "unmatched",
        ownerClerkId: a.clerkId,
        customerId: a.customerId,
        subscriptionId: a.subscriptionId,
        paymentId: a.paymentId,
        refundId: a.refundId,
        disputeId: a.disputeId,
        amount: a.amount,
        currency: a.currency,
      });
      return "missing" as const;
    }

    if (a.action === "hold") {
      await ctx.db.patch(row._id, {
        billingHold: a.kind,
        // Scope the hold to the subscription it concerns (falling back to the
        // account's current subscription). A later subscription id supersedes
        // it in applyPlan; a newer successful billing cycle releases a refund
        // hold there as well.
        billingHoldSubscriptionId: a.subscriptionId ?? row.dodoSubscriptionId,
        billingHoldAt: a.eventAt ?? Date.now(),
        billingHoldRef: a.holdRef,
      });
      await recordHoldEvent(ctx, {
        eventId: a.eventId,
        eventType: a.eventType,
        eventAt: a.eventAt,
        outcome: "hold_applied",
        ownerClerkId: row.clerkId,
        customerId: a.customerId,
        subscriptionId: a.subscriptionId ?? row.dodoSubscriptionId,
        paymentId: a.paymentId,
        refundId: a.refundId,
        disputeId: a.disputeId,
        amount: a.amount,
        currency: a.currency,
      });
      return "applied" as const;
    }

    const matches = row.billingHold === a.kind && row.billingHoldRef === a.holdRef;
    if (matches) {
      await ctx.db.patch(row._id, {
        billingHold: undefined,
        billingHoldSubscriptionId: undefined,
        billingHoldAt: undefined,
        billingHoldRef: undefined,
      });
    }
    await recordHoldEvent(ctx, {
      eventId: a.eventId,
      eventType: a.eventType,
      eventAt: a.eventAt,
      outcome: matches ? "hold_released" : "hold_unchanged",
      ownerClerkId: row.clerkId,
      customerId: a.customerId,
      subscriptionId: a.subscriptionId ?? row.dodoSubscriptionId,
      paymentId: a.paymentId,
      refundId: a.refundId,
      disputeId: a.disputeId,
      amount: a.amount,
      currency: a.currency,
    });
    return "applied" as const;
  },
});
