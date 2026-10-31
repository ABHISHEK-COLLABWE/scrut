import { internalQuery } from "../_generated/server";

/**
 * One read that proves the backend answers and describes scan pressure.
 * Health checks must stay free and fast — this is a handful of index reads.
 */
export const ping = internalQuery({
  args: {},
  handler: async (ctx) => {
    const queued = await ctx.db
      .query("scans")
      .withIndex("by_status", (q) => q.eq("status", "queued"))
      .collect();
    const running = await ctx.db
      .query("scans")
      .withIndex("by_status", (q) => q.eq("status", "running"))
      .collect();
    const oldestRunningAt = running.length
      ? running.reduce((min, r) => (r.updatedAt < min ? r.updatedAt : min), running[0]!.updatedAt)
      : null;
    return { ok: true as const, queued: queued.length, running: running.length, oldestRunningAt };
  },
});
