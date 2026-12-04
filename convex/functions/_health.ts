import { v } from "convex/values";
import type { MutationCtx } from "../_generated/server";
import { internalMutation } from "../_generated/server";
import { enqueueJob, recoverExpiredJobs } from "./jobs";

/**
 * Scheduled maintenance for the Convex backend.
 *
 * `reap` is the cron mutation: rows whose worker never settled them are
 * flipped to failed (queued/running/uploading), with their storage objects
 * collected. Convex mutations are serializable transactions, so the flip cannot
 * stomp a row that came back to life mid-sweep, and the sweep is idempotent —
 * which is what makes the five-minute cadence safe to run often.
 *
 * `pruneEvents` is the retention pass, run daily. Cron arguments are static
 * JSON, so the cutoff is computed at run time rather than at deploy time.
 *
 * The identity-free health read lives in `health.ts#ping`.
 */

const STALE_MS = 10 * 60 * 1000; // above the 300s platform cap, so quiet ≠ dead
const SWEEP_LIMIT = 20; // per status per run; the next run continues
const PRUNE_BATCH = 500;
const PRUNE_BATCHES = 4; // ≤2k events per daily run
const CANNED_UPLOAD =
  "the upload never finished — the archive stopped arriving. Start the scan again.";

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
    let abandoned = 0;

    // Lease expiry is the real worker-death signal. A job with a live lease is
    // left alone no matter how long its scan has been running; a job whose
    // lease expired is requeued with its archive intact, or dead-lettered once
    // its retry budget is gone. The old fixed ten-minute status sweep is
    // deliberately gone: it killed healthy long scans and could not retry.
    const recovered = await recoverExpiredJobs(ctx, 50);

    // Upgrade path for scans created before the queue existed (or a scan whose
    // job insert somehow never committed): backfill the missing queue row
    // instead of failing a run that may still be perfectly valid. Bounded per
    // sweep, so a large backlog drains over several five-minute ticks.
    let backfilled = 0;
    for (const status of ["queued", "running"] as const) {
      const rows = await ctx.db
        .query("scans")
        .withIndex("by_status", (q) => q.eq("status", status))
        .take(25);
      for (const row of rows) {
        const existing = await ctx.db
          .query("scan_jobs")
          .withIndex("by_scan", (q) => q.eq("scanId", row.id))
          .unique();
        if (existing) continue;
        await enqueueJob(ctx, { scanId: row.id, ownerId: row.ownerId, runAfter: now });
        backfilled += 1;
      }
    }

    // Abandoned chunked intakes: no slice arrived for the whole staleness
    // window, so nobody is still transferring. Collect the slices and settle
    // the row as a failure — visibly. Deleting it instead is what made a dead
    // upload indistinguishable from a scan that had not started yet: the
    // dashboard card said "Uploading…" for the best part of an hour, and the
    // person who pressed the button got no answer.
    for (const doc of await staleBatch(ctx, "uploading", cutoff)) {
      if (doc.archiveStorageId) await ctx.storage.delete(doc.archiveStorageId).catch(() => {});
      await collectChunks(ctx, doc.id);
      await ctx.db.patch(doc._id, {
        status: "failed",
        error: CANNED_UPLOAD,
        finishedAt: now,
        updatedAt: now,
        archiveStorageId: undefined,
      });
      abandoned += 1;
    }

    return {
      abandoned,
      requeued: recovered.requeued,
      failed: recovered.failed,
      backfilled,
    };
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
