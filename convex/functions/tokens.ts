import { v } from "convex/values";
import { internalMutation, internalQuery } from "../_generated/server";

/**
 * CI access tokens.
 *
 * Raw tokens never reach this table: the caller hashes them first and stores
 * only the digest. Lookup is by hash, so a database leak does not hand out
 * usable credentials. Every function is internal — the browser talks to a
 * Clerk-authenticated Next.js route, never here.
 */

export const create = internalMutation({
  args: {
    ownerId: v.string(),
    name: v.string(),
    prefix: v.string(),
    tokenHash: v.string(),
  },
  handler: async (ctx, a) => {
    const id = crypto.randomUUID();
    await ctx.db.insert("api_tokens", {
      id,
      ownerId: a.ownerId,
      name: a.name,
      prefix: a.prefix,
      tokenHash: a.tokenHash,
      createdAt: Date.now(),
    });
    return { id };
  },
});

export const findByHash = internalQuery({
  args: { tokenHash: v.string() },
  handler: async (ctx, { tokenHash }) => {
    return ctx.db
      .query("api_tokens")
      .withIndex("by_hash", (q) => q.eq("tokenHash", tokenHash))
      .unique();
  },
});

export const listByOwner = internalQuery({
  args: { ownerId: v.string() },
  handler: async (ctx, { ownerId }) => {
    return ctx.db
      .query("api_tokens")
      .withIndex("by_owner_created", (q) => q.eq("ownerId", ownerId))
      .order("desc")
      .take(20);
  },
});

export const countActive = internalQuery({
  args: { ownerId: v.string() },
  handler: async (ctx, { ownerId }) => {
    const rows = await ctx.db
      .query("api_tokens")
      .withIndex("by_owner_created", (q) => q.eq("ownerId", ownerId))
      .order("desc")
      .take(50);
    return rows.filter((row) => !row.revokedAt).length;
  },
});

export const revoke = internalMutation({
  args: { id: v.string(), ownerId: v.string() },
  handler: async (ctx, { id, ownerId }) => {
    const row = await ctx.db
      .query("api_tokens")
      .withIndex("by_token_id", (q) => q.eq("id", id))
      .unique();
    // The owner check is the real scope: an id leaked from another account
    // still resolves to nothing this caller may revoke.
    if (!row || row.ownerId !== ownerId) return false;
    if (!row.revokedAt) await ctx.db.patch(row._id, { revokedAt: Date.now() });
    return true;
  },
});

/**
 * Record a successful use. Best-effort at the call site: a slow write must not
 * delay the scan response, and the value is only shown in the token list.
 */
export const touch = internalMutation({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const row = await ctx.db
      .query("api_tokens")
      .withIndex("by_token_id", (q) => q.eq("id", id))
      .unique();
    if (row) await ctx.db.patch(row._id, { lastUsedAt: Date.now() });
  },
});
