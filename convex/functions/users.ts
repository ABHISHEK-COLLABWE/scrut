import { v } from "convex/values";
import type { MutationCtx } from "../_generated/server";
import { internalMutation, internalQuery } from "../_generated/server";

/**
 * The identity mirror, server-to-server only.
 *
 * Every function here is `internal*`: the Next.js routes reach it with the
 * deployment's admin key, and no browser can call it. That is deliberate —
 * the app is a security product, and a public mutation that takes a
 * `clerkId` would be a one-line privilege bypass.
 */

const profileFields = {
  firstName: v.optional(v.string()),
  lastName: v.optional(v.string()),
  name: v.optional(v.string()),
  imageUrl: v.optional(v.string()),
  emailVerifiedAt: v.optional(v.number()),
};

export const getByClerk = internalQuery({
  args: { clerkId: v.string() },
  handler: async (ctx, { clerkId }) => {
    return ctx.db
      .query("users")
      .withIndex("by_clerk", (q) => q.eq("clerkId", clerkId))
      .unique();
  },
});

export const getByCustomer = internalQuery({
  args: { customerId: v.string() },
  handler: async (ctx, { customerId }) => {
    return ctx.db
      .query("users")
      .withIndex("by_dodo_customer", (q) => q.eq("dodoCustomerId", customerId))
      .unique();
  },
});

export const getBySubscription = internalQuery({
  args: { subscriptionId: v.string() },
  handler: async (ctx, { subscriptionId }) => {
    return ctx.db
      .query("users")
      .withIndex("by_dodo_subscription", (q) => q.eq("dodoSubscriptionId", subscriptionId))
      .unique();
  },
});

/**
 * Mirror the Clerk identity. One transaction: read by Clerk id, patch if it
 * exists, adopt an email-matching row if it does not, insert otherwise.
 * Convex mutations are serializable, so this replaces the old upsert/P2002
 * dance without a race window.
 */
export const ensureUser = internalMutation({
  args: {
    clerkId: v.string(),
    email: v.string(),
    ...profileFields,
  },
  handler: async (ctx, a) => {
    const profile = {
      email: a.email,
      firstName: a.firstName,
      lastName: a.lastName,
      name: a.name,
      imageUrl: a.imageUrl,
      emailVerifiedAt: a.emailVerifiedAt,
    };
    const now = Date.now();
    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerk", (q) => q.eq("clerkId", a.clerkId))
      .unique();
    // A row predating the free trial gets its clock started on the first
    // signed-in touch; Pro rows (and past subscribers) never enter a trial.
    const startsTrial = (row: {
      plan?: string;
      trialStartedAt?: number;
      dodoSubscriptionId?: string;
    }) =>
      row.trialStartedAt === undefined &&
      row.plan !== "pro" &&
      !row.dodoSubscriptionId;
    if (existing) {
      await ctx.db.patch(existing._id, {
        ...profile,
        ...(startsTrial(existing) ? { trialStartedAt: now } : {}),
      });
      return existing.id;
    }
    // Account recovery: the Clerk identity changed but the address is the
    // same person. Only a VERIFIED address proves that — an unverified one is
    // a string the person typed, and adopting on it would hand whoever claims
    // the victim's address their scans and plan. Multiple rows for one address
    // (an earlier unverified claim) are ambiguous: none is adopted, and the
    // caller gets its own row instead of a thrown `.unique()`.
    if (a.emailVerifiedAt !== undefined) {
      const byEmail = await ctx.db
        .query("users")
        .withIndex("by_email", (q) => q.eq("email", a.email))
        .collect();
      const match = byEmail.length === 1 ? byEmail[0] : undefined;
      if (match) {
        await ctx.db.patch(match._id, {
          ...profile,
          clerkId: a.clerkId,
          ...(startsTrial(match) ? { trialStartedAt: now } : {}),
        });
        return match.id;
      }
    }
    const id = crypto.randomUUID();
    await ctx.db.insert("users", {
      id,
      clerkId: a.clerkId,
      email: a.email,
      firstName: a.firstName,
      lastName: a.lastName,
      name: a.name,
      imageUrl: a.imageUrl,
      emailVerifiedAt: a.emailVerifiedAt,
      trialStartedAt: now,
      role: "user",
      plan: "free",
      planStatus: "inactive",
      createdAt: now,
    });
    return id;
  },
});

/** First writer wins: a concurrent checkout must not replace a linked customer. */
export const claimCustomer = internalMutation({
  args: { clerkId: v.string(), customerId: v.string() },
  handler: async (ctx, { clerkId, customerId }) => {
    const row = await ctx.db
      .query("users")
      .withIndex("by_clerk", (q) => q.eq("clerkId", clerkId))
      .unique();
    if (!row) return { linked: null, conflict: false };
    if (row.dodoCustomerId) return { linked: row.dodoCustomerId, conflict: false };
    // Convex has no unique constraint on dodoCustomerId; a customer already
    // attached to a different account must not be linked twice (it would make
    // the webhook's .unique() lookup throw and could cross-wire billing).
    const holder = await ctx.db
      .query("users")
      .withIndex("by_dodo_customer", (q) => q.eq("dodoCustomerId", customerId))
      .unique();
    if (holder && holder._id !== row._id) {
      return { linked: null, conflict: true };
    }
    await ctx.db.patch(row._id, { dodoCustomerId: customerId });
    return { linked: customerId, conflict: false };
  },
});

/** Forget a customer id minted in the other Dodo mode (checkout retry path). */
export const clearCustomer = internalMutation({
  args: { clerkId: v.string(), customerId: v.string() },
  handler: async (ctx, { clerkId, customerId }) => {
    const row = await ctx.db
      .query("users")
      .withIndex("by_clerk", (q) => q.eq("clerkId", clerkId))
      .unique();
    if (!row || row.dodoCustomerId !== customerId) return { cleared: false };
    await ctx.db.patch(row._id, { dodoCustomerId: undefined });
    return { cleared: true };
  },
});

/**
 * Record one billing webhook delivery in the durable ledger. Called only from
 * inside the same serializable mutation as any entitlement/hold state change,
 * so dedupe and state can never disagree after a crash.
 */
async function recordPlanEvent(
  ctx: MutationCtx,
  a: {
    eventId: string;
    eventType?: string;
    eventAt?: number;
    outcome: string;
    ownerClerkId?: string;
    customerId?: string;
    subscriptionId?: string;
  }
): Promise<void> {
  await ctx.db.insert("billing_webhook_events", {
    eventId: a.eventId,
    eventType: a.eventType ?? "subscription",
    providerEventAt: a.eventAt,
    receivedAt: Date.now(),
    outcome: a.outcome,
    ownerClerkId: a.ownerClerkId,
    customerId: a.customerId,
    subscriptionId: a.subscriptionId,
  });
}

/**
 * Apply a subscription snapshot only if it is newer than the last applied one.
 * The ordering guard is the read, and the write is in the same serializable
 * transaction — a delayed `active` cannot resurrect a cancelled plan.
 *
 * Dedupe by webhook event id is also transactional: a redelivered event is
 * recognized before any write, and every outcome (applied, stale, conflict,
 * unmatched) is recorded in `billing_webhook_events`.
 */
export const applyPlan = internalMutation({
  args: {
    clerkId: v.string(),
    plan: v.string(),
    planStatus: v.string(),
    planRenewsAt: v.optional(v.number()),
    planEventAt: v.optional(v.number()),
    dodoCustomerId: v.optional(v.string()),
    dodoSubscriptionId: v.optional(v.string()),
    eventId: v.optional(v.string()),
    eventType: v.optional(v.string()),
  },
  handler: async (ctx, a) => {
    if (a.eventId) {
      const seen = await ctx.db
        .query("billing_webhook_events")
        .withIndex("by_event_id", (q) => q.eq("eventId", a.eventId!))
        .unique();
      if (seen) return "duplicate" as const;
    }
    const row = await ctx.db
      .query("users")
      .withIndex("by_clerk", (q) => q.eq("clerkId", a.clerkId))
      .unique();
    if (!row) {
      if (a.eventId) {
        await recordPlanEvent(ctx, {
          eventId: a.eventId,
          eventType: a.eventType,
          eventAt: a.planEventAt,
          outcome: "unmatched",
          ownerClerkId: a.clerkId,
          customerId: a.dodoCustomerId,
          subscriptionId: a.dodoSubscriptionId,
        });
      }
      return "missing" as const;
    }
    if (a.planEventAt !== undefined && row.planEventAt !== undefined) {
      if (row.planEventAt >= a.planEventAt) {
        if (a.eventId) {
          await recordPlanEvent(ctx, {
            eventId: a.eventId,
            eventType: a.eventType,
            eventAt: a.planEventAt,
            outcome: "stale",
            ownerClerkId: row.clerkId,
            customerId: a.dodoCustomerId,
            subscriptionId: a.dodoSubscriptionId,
          });
        }
        return "stale" as const;
      }
    }
    // Postgres enforced one customer id per row with a unique index; Convex has
    // no unique constraints, so the conflict is checked here. The customer id
    // is already attached to another row (for example an account re-created
    // under a new Clerk id): entitlement still wins, the conflicting link is
    // dropped.
    let customerId = a.dodoCustomerId;
    if (customerId) {
      const wanted = customerId;
      const holder = await ctx.db
        .query("users")
        .withIndex("by_dodo_customer", (q) => q.eq("dodoCustomerId", wanted))
        .unique();
      if (holder && holder._id !== row._id) customerId = undefined;
    }
    // Subscription ids must also be globally unique: two rows carrying the
    // same id would make `getBySubscription` throw for every future webhook.
    // A conflicting event belongs to the other row; never duplicate it here.
    if (a.dodoSubscriptionId) {
      const subHolder = await ctx.db
        .query("users")
        .withIndex("by_dodo_subscription", (q) =>
          q.eq("dodoSubscriptionId", a.dodoSubscriptionId!)
        )
        .unique();
      if (subHolder && subHolder._id !== row._id) {
        if (a.eventId) {
          await recordPlanEvent(ctx, {
            eventId: a.eventId,
            eventType: a.eventType,
            eventAt: a.planEventAt,
            outcome: "conflict",
            ownerClerkId: a.clerkId,
            customerId: a.dodoCustomerId,
            subscriptionId: a.dodoSubscriptionId,
          });
        }
        return "conflict" as const;
      }
    }
    // Holds are scoped to the subscription they were recorded against. A new
    // subscription id supersedes any hold; and a refund hold (unlike an open
    // dispute) is cleared by a newer successful billing snapshot for the same
    // subscription, so a later renewal Dodo actually collected restores Pro.
    const newSubscription =
      Boolean(row.billingHoldSubscriptionId) &&
      Boolean(a.dodoSubscriptionId) &&
      row.billingHoldSubscriptionId !== a.dodoSubscriptionId;
    const newerPaidCycle =
      row.billingHold === "refund" &&
      a.plan === "pro" &&
      a.planEventAt !== undefined &&
      row.billingHoldAt !== undefined &&
      a.planEventAt > row.billingHoldAt;
    const clearHold = Boolean(row.billingHold) && (newSubscription || newerPaidCycle);
    await ctx.db.patch(row._id, {
      plan: a.plan,
      planStatus: a.planStatus,
      planRenewsAt: a.planRenewsAt,
      // A snapshot with no provider timestamp must not erase the ordering
      // watermark: a later late-delivered stale event would then be accepted.
      ...(a.planEventAt !== undefined ? { planEventAt: a.planEventAt } : {}),
      ...(customerId ? { dodoCustomerId: customerId } : {}),
      ...(a.dodoSubscriptionId ? { dodoSubscriptionId: a.dodoSubscriptionId } : {}),
      ...(clearHold
        ? {
            billingHold: undefined,
            billingHoldSubscriptionId: undefined,
            billingHoldAt: undefined,
            billingHoldRef: undefined,
          }
        : {}),
    });
    if (a.eventId) {
      await recordPlanEvent(ctx, {
        eventId: a.eventId,
        eventType: a.eventType,
        eventAt: a.planEventAt,
        outcome: "applied",
        ownerClerkId: row.clerkId,
        customerId: customerId ?? a.dodoCustomerId,
        subscriptionId: a.dodoSubscriptionId,
      });
    }
    return "applied" as const;
  },
});

/** Ops-only eligibility switch. Absent/active means the account may hold Pro. */
export const setAccountStatus = internalMutation({
  args: {
    clerkId: v.string(),
    status: v.union(v.literal("active"), v.literal("suspended"), v.literal("disabled")),
  },
  handler: async (ctx, { clerkId, status }) => {
    const row = await ctx.db
      .query("users")
      .withIndex("by_clerk", (q) => q.eq("clerkId", clerkId))
      .unique();
    if (!row) return false;
    await ctx.db.patch(row._id, { accountStatus: status });
    return true;
  },
});

/** Test/dev seam: delete one user by Clerk id (never exposed to the app). */
export const remove = internalMutation({
  args: { clerkId: v.string() },
  handler: async (ctx, { clerkId }) => {
    const row = await ctx.db
      .query("users")
      .withIndex("by_clerk", (q) => q.eq("clerkId", clerkId))
      .unique();
    if (!row) return false;
    await ctx.db.delete(row._id);
    return true;
  },
});
