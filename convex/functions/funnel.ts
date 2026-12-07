import { v } from "convex/values";
import { internalMutation, internalQuery } from "../_generated/server";

/**
 * First-party funnel events.
 *
 * The product's legal copy says no third-party analytics, so conversion data is
 * recorded server-side, in this database, with no script, cookie or third-party
 * call. Events are append-only counts, not sessions: a name, an optional owner,
 * a small props bag and a timestamp. No IP, user agent, email or report content.
 *
 * Writes are best-effort. A funnel event must never fail the paid action it
 * describes, so callers fire-and-forget through lib/funnel.ts.
 */
export const record = internalMutation({
  args: {
    name: v.string(),
    ownerId: v.optional(v.string()),
    props: v.optional(v.record(v.string(), v.any())),
  },
  handler: async (ctx, a) => {
    await ctx.db.insert("funnel_events", {
      id: crypto.randomUUID(),
      name: a.name,
      ownerId: a.ownerId,
      props: a.props,
      createdAt: Date.now(),
    });
  },
});

/**
 * Counts by event name since an instant. Bounded: a report over a wider window
 * than the take limit reports `truncated` rather than scanning the table.
 */
export const counts = internalQuery({
  args: { since: v.number(), limit: v.optional(v.number()) },
  handler: async (ctx, { since, limit }) => {
    const cap = Math.min(Math.max(1, limit ?? 20_000), 50_000);
    const rows = await ctx.db
      .query("funnel_events")
      .withIndex("by_created", (q) => q.gte("createdAt", since))
      .take(cap);
    const counts: Record<string, number> = {};
    for (const row of rows) counts[row.name] = (counts[row.name] ?? 0) + 1;
    return { total: rows.length, counts, truncated: rows.length === cap };
  },
});
