import { v } from "convex/values";
import { internalMutation, internalQuery } from "../_generated/server";

/**
 * The transcript. `ts` stays an explicit ms timestamp (not `_creationTime`):
 * the SSE pump advances a `ts > lastTs` pointer, and insertion order is not a
 * clock.
 */

export const emit = internalMutation({
  args: {
    scanId: v.string(),
    agent: v.string(),
    level: v.string(),
    message: v.string(),
    meta: v.optional(v.record(v.string(), v.any())),
  },
  handler: async (ctx, a) => {
    await ctx.db.insert("scan_events", {
      id: crypto.randomUUID(),
      scanId: a.scanId,
      ts: Date.now(),
      agent: a.agent,
      level: a.level,
      message: a.message,
      meta: a.meta,
    });
    return true;
  },
});

export const listByScan = internalQuery({
  args: { scanId: v.string() },
  handler: async (ctx, { scanId }) => {
    return ctx.db
      .query("scan_events")
      .withIndex("by_scan_ts", (q) => q.eq("scanId", scanId))
      .collect();
  },
});

export const listAfter = internalQuery({
  args: { scanId: v.string(), afterTs: v.number() },
  handler: async (ctx, { scanId, afterTs }) => {
    return ctx.db
      .query("scan_events")
      .withIndex("by_scan_ts", (q) => q.eq("scanId", scanId).gt("ts", afterTs))
      .collect();
  },
});

/**
 * Retention pass: delete events older than the cutoff, one bounded batch per
 * call. The age-ordered index means pruning touches only the rows it removes.
 *
 * The old version read every scan and every event to keep events on live runs;
 * that is no longer needed — the reaper settles anything older than ten
 * minutes, so an event past the retention window can only belong to a dead
 * scan. Deleting it unconditionally also lets the batch advance instead of
 * re-reading rows it refuses to delete on every run.
 */
export const pruneOlderThan = internalMutation({
  args: { cutoff: v.number(), batch: v.optional(v.number()) },
  handler: async (ctx, { cutoff, batch }) => {
    const rows = await ctx.db
      .query("scan_events")
      .withIndex("by_ts", (q) => q.lt("ts", cutoff))
      .take(Math.min(batch ?? 500, 2000));
    for (const row of rows) await ctx.db.delete(row._id);
    return rows.length;
  },
});
