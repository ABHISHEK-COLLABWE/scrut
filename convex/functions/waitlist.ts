import { v } from "convex/values";
import { internalMutation, internalQuery } from "../_generated/server";

/** Waitlist capture. Email uniqueness is an index read + insert in one tx. */
export const upsert = internalMutation({
  args: { email: v.string(), source: v.string() },
  handler: async (ctx, { email, source }) => {
    const existing = await ctx.db
      .query("waitlist_entries")
      .withIndex("by_email", (q) => q.eq("email", email))
      .unique();
    if (existing) {
      return { created: false, position: await positionOf(ctx, existing.createdAt) };
    }
    const createdAt = Date.now();
    await ctx.db.insert("waitlist_entries", {
      id: crypto.randomUUID(),
      email,
      source,
      createdAt,
    });
    return { created: true, position: await positionOf(ctx, createdAt) };
  },
});

export const countAll = internalQuery({
  args: {},
  handler: async (ctx) => {
    const rows = await ctx.db.query("waitlist_entries").collect();
    return rows.length;
  },
});

async function positionOf(ctx: { db: any }, createdAt: number): Promise<number> {
  const rows = await ctx.db.query("waitlist_entries").collect();
  return rows.filter((r: { createdAt: number }) => r.createdAt <= createdAt).length;
}
