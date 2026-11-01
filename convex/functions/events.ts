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
