import { v } from "convex/values";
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
    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerk", (q) => q.eq("clerkId", a.clerkId))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, profile);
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
        await ctx.db.patch(match._id, { ...profile, clerkId: a.clerkId });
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
      role: "user",
      plan: "free",
      planStatus: "inactive",
      createdAt: Date.now(),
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
    if (!row) return { linked: null };
    if (row.dodoCustomerId) return { linked: row.dodoCustomerId };
    await ctx.db.patch(row._id, { dodoCustomerId: customerId });
    return { linked: customerId };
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
 * Apply a subscription snapshot only if it is newer than the last applied one.
 * The ordering guard is the read, and the write is in the same serializable
 * transaction — a delayed `active` cannot resurrect a cancelled plan.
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
  },
  handler: async (ctx, a) => {
    const row = await ctx.db
      .query("users")
      .withIndex("by_clerk", (q) => q.eq("clerkId", a.clerkId))
      .unique();
    if (!row) return "missing" as const;
    if (a.planEventAt !== undefined && row.planEventAt !== undefined) {
      if (row.planEventAt >= a.planEventAt) return "stale" as const;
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
    await ctx.db.patch(row._id, {
      plan: a.plan,
      planStatus: a.planStatus,
      planRenewsAt: a.planRenewsAt,
      planEventAt: a.planEventAt,
      ...(customerId ? { dodoCustomerId: customerId } : {}),
      ...(a.dodoSubscriptionId ? { dodoSubscriptionId: a.dodoSubscriptionId } : {}),
    });
    return "applied" as const;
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
