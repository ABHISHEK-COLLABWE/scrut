import { v } from "convex/values";
import type { MutationCtx } from "../_generated/server";
import { internalMutation, internalQuery } from "../_generated/server";

/**
 * Health + reaper for the Convex backend — the native twin of
 * apps/web/src/lib/health-checks.ts + lib/scan-reaper.ts.
 *
 * `census` is the identity-free read a health surface can serve: status counts
 * and the oldest running heartbeat. `reap` is the hourly cron mutation: rows
 * whose worker never settled them are flipped to failed (queued/running) or
 * deleted outright (abandoned uploads), with their storage objects collected.
 * Convex mutations are serializable transactions, so the flip cannot stomp a
 * row that came back to life mid-sweep, and the sweep is idempotent —
 * at-most-once scheduling makes exactly that safe.
 *
 * `pruneEvents` is the retention pass, run daily. Cron arguments are static
 * JSON, so the cutoff is computed at run time rather than at deploy time.
 */

const STALE_MS = 10 * 60 * 1000; // above the 300s platform cap, so quiet ≠ dead
const SWEEP_LIMIT = 20; // per status per run; the next hourly run continues
const PRUNE_BATCH = 500;
const PRUNE_BATCHES = 4; // ≤2k events per daily run
const CANNED_FAILURE = "scan interrupted — the worker died mid-run; start it again.";

export const census = internalQuery({
  args: {},
  handler: async (ctx) => {
    // Capped for the same reason as scans:health:ping — a probe must not be
    // the load. The numbers are a floor at the cap, which is all "is anything
    // backing up" needs.
    const [queued, running] = await Promise.all([
      ctx.db
        .query("scans")
        .withIndex("by_status", (q) => q.eq("status", "queued"))
        .take(1000),
      ctx.db
        .query("scans")
        .withIndex("by_status", (q) => q.eq("status", "running"))
        .take(1000),
    ]);
    // (status, updatedAt) ascending: the first row is the oldest heartbeat.
    const oldest = await ctx.db
      .query("scans")
      .withIndex("by_status_updated", (q) => q.eq("status", "running"))
      .first();
    return {
      db: { ok: true, latencyMs: null },
      stuck: {
        queued: queued.length,
        running: running.length,
        oldestRunningMs: oldest ? Date.now() - oldest.updatedAt : null,
      },
    };
  },
});

/** Delete a scan's chunk rows and their storage objects. */
async function collectChunks(ctx: MutationCtx, scanId: string): Promise<void> {
  const chunks = await ctx.db
    .query("scan_chunks")
    .withIndex("by_scan_seq", (q) => q.eq("scanId", scanId))
    .collect();
  for (const chunk of chunks) {
    await ctx.storage.delete(chunk.storageId).catch(() => {});
    await ctx.db.delete(chunk._id);
  }
}

/** Oldest stale rows in one status — index-bounded, never a full status scan. */
async function staleBatch(ctx: MutationCtx, status: string, cutoff: number) {
  return ctx.db
    .query("scans")
    .withIndex("by_status_updated", (q) => q.eq("status", status).lt("updatedAt", cutoff))
    .take(SWEEP_LIMIT);
}

export const reap = internalMutation({
  args: {},
  handler: async (ctx) => {
    const now = Date.now();
    const cutoff = now - STALE_MS;
    let flipped = 0;
    let abandoned = 0;

    // In-flight rows: the worker is gone. Fail the run, free its archive and
    // slices, and clear the storage pointer so nothing references a deleted id.
    for (const status of ["queued", "running"] as const) {
      for (const doc of await staleBatch(ctx, status, cutoff)) {
        if (doc.archiveStorageId) await ctx.storage.delete(doc.archiveStorageId).catch(() => {});
        await collectChunks(ctx, doc.id);
        await ctx.db.patch(doc._id, {
          status: "failed",
          error: CANNED_FAILURE,
          finishedAt: now,
          updatedAt: now,
          archiveStorageId: undefined,
        });
        flipped += 1;
      }
    }

    // Abandoned chunked intakes: no worker ever attached and nobody is
    // waiting — delete outright, children included.
    for (const doc of await staleBatch(ctx, "uploading", cutoff)) {
      if (doc.archiveStorageId) await ctx.storage.delete(doc.archiveStorageId).catch(() => {});
      await collectChunks(ctx, doc.id);
      await ctx.db.delete(doc._id);
      abandoned += 1;
    }

    return { flipped, abandoned };
  },
});

/**
 * Retention: events older than `retentionDays` are deleted in bounded batches.
 * The reaper settles anything older than ten minutes, so an event past the
 * retention window can only belong to a dead scan — no status check needed,
 * which is also what lets each batch make progress.
 */
export const pruneEvents = internalMutation({
  args: {
    retentionDays: v.optional(v.number()),
    maxBatches: v.optional(v.number()),
  },
  handler: async (ctx, { retentionDays, maxBatches }) => {
    const days = retentionDays ?? 90;
    if (days <= 0) return 0;
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    let total = 0;
    for (let i = 0; i < (maxBatches ?? PRUNE_BATCHES); i++) {
      const rows = await ctx.db
        .query("scan_events")
        .withIndex("by_ts", (q) => q.lt("ts", cutoff))
        .take(PRUNE_BATCH);
      for (const row of rows) await ctx.db.delete(row._id);
      total += rows.length;
      if (rows.length < PRUNE_BATCH) break;
    }
    return total;
  },
});
