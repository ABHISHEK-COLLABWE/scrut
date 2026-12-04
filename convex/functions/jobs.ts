import { v } from "convex/values";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { internalMutation, internalQuery } from "../_generated/server";

/**
 * Durable scan queue.
 *
 * The request that accepts an upload only creates rows; it never runs the
 * scanner. A separate worker claims one job at a time under a lease, keeps the
 * lease alive while it works, and either completes, retries with backoff, or
 * dead-letters the job. That separation is the whole reliability story:
 *
 * - a deploy/restart cannot kill the only copy of a running scan;
 * - two workers cannot run the same scan because the claim is one serializable
 *   mutation;
 * - a worker that dies is detected by lease expiry, not by a fixed 300s
 *   request timeout;
 * - a transient provider/storage failure can retry without charging the user a
 *   second scan, while the archive is still intact.
 *
 * The scan row remains the UI source of truth. Job state is deliberately
 * separate so a retry can move a scan back to queued without losing its source
 * name, findings, or transcript.
 */

const DEFAULT_MAX_ATTEMPTS = 3;
const CLAIM_BATCH = 20;
const MAX_ERROR_CHARS = 500;

export function clampError(value: unknown): string {
  const raw = value instanceof Error ? value.message : String(value ?? "scan failed");
  return raw.replace(/\s+/g, " ").trim().slice(0, MAX_ERROR_CHARS) || "scan failed";
}

type JobDoc = {
  _id: any;
  scanId: string;
  ownerId: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  runAfter: number;
  leaseUntil?: number;
  workerId?: string;
  lastError?: string;
  createdAt: number;
  updatedAt: number;
  finishedAt?: number;
};

async function findJob(ctx: MutationCtx | QueryCtx, scanId: string): Promise<JobDoc | null> {
  return (await ctx.db
    .query("scan_jobs")
    .withIndex("by_scan", (q) => q.eq("scanId", scanId))
    .unique()) as JobDoc | null;
}

/**
 * Idempotent enqueue. Called inside the same mutation that creates the scan
 * (or that promotes a chunked upload to queued), so a committed scan can never
 * exist without its queue row. A second call for the same scan is a no-op.
 */
export async function enqueueJob(
  ctx: MutationCtx,
  args: { scanId: string; ownerId: string; runAfter?: number; maxAttempts?: number }
): Promise<void> {
  const existing = await findJob(ctx, args.scanId);
  if (existing) return;
  const now = Date.now();
  await ctx.db.insert("scan_jobs", {
    scanId: args.scanId,
    ownerId: args.ownerId,
    status: "queued",
    attempts: 0,
    maxAttempts: Math.max(1, Math.floor(args.maxAttempts ?? DEFAULT_MAX_ATTEMPTS)),
    runAfter: args.runAfter ?? now,
    createdAt: now,
    updatedAt: now,
  });
}

async function markScanRunning(ctx: MutationCtx, scanId: string, now: number) {
  const scan = await ctx.db
    .query("scans")
    .withIndex("by_legacy_id", (q) => q.eq("id", scanId))
    .unique();
  if (!scan) return null;
  if (scan.status === "done" || scan.status === "failed") return scan;
  await ctx.db.patch(scan._id, {
    status: "running",
    startedAt: scan.startedAt ?? now,
    error: undefined,
    updatedAt: now,
  });
  return scan;
}

async function claimOne(
  ctx: MutationCtx,
  job: JobDoc,
  workerId: string,
  leaseMs: number,
  now: number
): Promise<
  | { scanId: string; ownerId: string; attempt: number; maxAttempts: number; leaseMs: number }
  | null
> {
  if (job.status !== "queued" || job.runAfter > now) return null;
  if (job.attempts >= job.maxAttempts) {
    await deadLetter(ctx, job, "retry budget exhausted", now);
    return null;
  }
  const scan = await markScanRunning(ctx, job.scanId, now);
  if (!scan || scan.status === "done" || scan.status === "failed") {
    // A worker can die after the pipeline commits `done` but before it settles
    // the queue row. Mirror the scan instead of calling a successful scan
    // failed; the report is the source of truth.
    await ctx.db.patch(job._id, {
      status: scan?.status === "done" ? "done" : "failed",
      leaseUntil: undefined,
      workerId: undefined,
      lastError: scan ? undefined : "scan row is missing",
      updatedAt: now,
      finishedAt: now,
    });
    // A crash between the terminal scan write and the pipeline cleanup
    // must not leave the source archive and slices behind.
    await collectArtifacts(ctx, job.scanId).catch(() => {});
    return null;
  }
  const attempt = job.attempts + 1;
  await ctx.db.patch(job._id, {
    status: "running",
    attempts: attempt,
    leaseUntil: now + leaseMs,
    workerId,
    lastError: undefined,
    updatedAt: now,
  });
  return {
    scanId: job.scanId,
    ownerId: job.ownerId,
    attempt,
    maxAttempts: job.maxAttempts,
    leaseMs,
  };
}

/**
 * Claim the oldest ready job. Serializability does the work: if two workers
 * read the same candidate, one write set conflicts and its transaction is
 * retried against the other worker committed running row.
 */
export const claimNext = internalMutation({
  args: {
    workerId: v.string(),
    leaseMs: v.number(),
  },
  handler: async (ctx, { workerId, leaseMs }) => {
    const now = Date.now();
    const candidates = (await ctx.db
      .query("scan_jobs")
      .withIndex("by_status_runAfter", (q) => q.eq("status", "queued").lte("runAfter", now))
      .order("asc")
      .take(CLAIM_BATCH)) as JobDoc[];
    for (const job of candidates) {
      const claimed = await claimOne(ctx, job, workerId, leaseMs, now);
      if (claimed) return claimed;
    }
    return null;
  },
});

/** Claim one known scan for the local inline worker. Returns null if it lost a race. */
export const claimScan = internalMutation({
  args: {
    scanId: v.string(),
    workerId: v.string(),
    leaseMs: v.number(),
  },
  handler: async (ctx, { scanId, workerId, leaseMs }) => {
    const job = await findJob(ctx, scanId);
    if (!job) return null;
    return claimOne(ctx, job, workerId, leaseMs, Date.now());
  },
});

/**
 * Extend the lease. A false result means this worker no longer owns the job
 * (lease expired and another worker may already have it), and the caller must
 * stop writing instead of racing the new owner.
 */
export const heartbeat = internalMutation({
  args: { scanId: v.string(), workerId: v.string(), leaseMs: v.number() },
  handler: async (ctx, { scanId, workerId, leaseMs }) => {
    const job = await findJob(ctx, scanId);
    if (!job || job.status !== "running" || job.workerId !== workerId) return false;
    const now = Date.now();
    await ctx.db.patch(job._id, { leaseUntil: now + leaseMs, updatedAt: now });
    const scan = await ctx.db
      .query("scans")
      .withIndex("by_legacy_id", (q) => q.eq("id", scanId))
      .unique();
    if (scan?.status === "running") {
      await ctx.db.patch(scan._id, { updatedAt: now });
    }
    return true;
  },
});

/** Settle a successful run. The pipeline already wrote done and findings. */
export const complete = internalMutation({
  args: { scanId: v.string(), workerId: v.string() },
  handler: async (ctx, { scanId, workerId }) => {
    const job = await findJob(ctx, scanId);
    if (!job || job.status !== "running" || job.workerId !== workerId) return false;
    const now = Date.now();
    await ctx.db.patch(job._id, {
      status: "done",
      leaseUntil: undefined,
      workerId: undefined,
      lastError: undefined,
      updatedAt: now,
      finishedAt: now,
    });
    return true;
  },
});

async function collectArtifacts(ctx: MutationCtx, scanId: string) {
  const scan = await ctx.db
    .query("scans")
    .withIndex("by_legacy_id", (q) => q.eq("id", scanId))
    .unique();
  if (scan?.archiveStorageId) {
    try {
      await ctx.storage.delete(scan.archiveStorageId);
      // Delete the Convex blob, but leave `archiveKey` for the archive sweep:
      // this mutation cannot reach S3, and clearing the pointer would orphan
      // the object there. The sweep deletes the object, then clears the key.
      await ctx.db.patch(scan._id, {
        archiveStorageId: undefined,
        updatedAt: Date.now(),
      });
    } catch {
      // Keep the pointer so storage cleanup can be retried rather than
      // silently orphaning the blob.
    }
  }
  const chunks = await ctx.db
    .query("scan_chunks")
    .withIndex("by_scan_seq", (q) => q.eq("scanId", scanId))
    .collect();
  for (const chunk of chunks) {
    try {
      await ctx.storage.delete(chunk.storageId);
      await ctx.db.delete(chunk._id);
    } catch {
      // Keep the row when its blob could not be deleted; deleting the row
      // here would orphan the blob with no pointer left to retry from.
    }
  }
}

async function deadLetter(ctx: MutationCtx, job: JobDoc, error: string, now: number) {
  await ctx.db.patch(job._id, {
    status: "failed",
    leaseUntil: undefined,
    workerId: undefined,
    lastError: clampError(error),
    updatedAt: now,
    finishedAt: now,
  });
  const scan = await ctx.db
    .query("scans")
    .withIndex("by_legacy_id", (q) => q.eq("id", job.scanId))
    .unique();
  // The report is the source of truth. A worker can die after committing it
  // but before settling the queue row; never turn that success into a failure.
  if (scan?.status === "done") {
    await ctx.db.patch(job._id, {
      status: "done",
      lastError: undefined,
      updatedAt: now,
    });
    await collectArtifacts(ctx, job.scanId).catch(() => {});
    return;
  }
  if (scan && scan.status !== "failed") {
    await ctx.db.patch(scan._id, {
      status: "failed",
      error: "This scan could not be completed. Start it again.",
      finishedAt: now,
      updatedAt: now,
    });
  }
  // A dead job is terminal: the archive and slice rows are no longer needed.
  // Doing this here (rather than in a later sweep) bounds storage growth even
  // when a scan dies repeatedly right after being claimed.
  await collectArtifacts(ctx, job.scanId).catch(() => {});
}

/**
 * Release a failed attempt. With attempts left, the job goes back to queued
 * after a jittered backoff and the scan returns to queued — the archive is
 * intentionally untouched so the retry can read it. At the budget, the job and
 * scan are terminal and the reaper cleanup path owns the bytes.
 */
export const retry = internalMutation({
  args: {
    scanId: v.string(),
    workerId: v.string(),
    error: v.string(),
    delayMs: v.number(),
  },
  handler: async (ctx, { scanId, workerId, error, delayMs }) => {
    const job = await findJob(ctx, scanId);
    if (!job || job.status !== "running" || job.workerId !== workerId) {
      return { retried: false as const, attempts: job?.attempts ?? 0 };
    }
    const now = Date.now();
    if (job.attempts >= job.maxAttempts) {
      await deadLetter(ctx, job, error, now);
      return { retried: false as const, attempts: job.attempts };
    }
    await ctx.db.patch(job._id, {
      status: "queued",
      runAfter: now + Math.max(0, delayMs),
      leaseUntil: undefined,
      workerId: undefined,
      lastError: clampError(error),
      updatedAt: now,
    });
    const scan = await ctx.db
      .query("scans")
      .withIndex("by_legacy_id", (q) => q.eq("id", scanId))
      .unique();
    if (scan && scan.status !== "done" && scan.status !== "failed") {
      await ctx.db.patch(scan._id, {
        status: "queued",
        error: "Scan hit a temporary problem — retrying automatically.",
        startedAt: undefined,
        updatedAt: now,
      });
    }
    return { retried: true as const, attempts: job.attempts };
  },
});

/** Permanent failure (bad archive, invalid target, exhausted provider). */
export const fail = internalMutation({
  args: { scanId: v.string(), workerId: v.string(), error: v.string() },
  handler: async (ctx, { scanId, workerId, error }) => {
    const job = await findJob(ctx, scanId);
    if (!job || job.status !== "running" || job.workerId !== workerId) return false;
    await deadLetter(ctx, job, error, Date.now());
    return true;
  },
});

/**
 * Lease-expiry recovery used by the five-minute Convex cron. This is the
 * crash detector: the worker process may have been killed without a chance to
 * release anything, so the only durable evidence is an expired leaseUntil.
 */
export async function recoverExpiredJobs(
  ctx: MutationCtx,
  limit = 50
): Promise<{ requeued: number; failed: number }> {
  const now = Date.now();
  const expired = (await ctx.db
    .query("scan_jobs")
    .withIndex("by_status_lease", (q) => q.eq("status", "running").lt("leaseUntil", now))
    .take(limit)) as JobDoc[];
  let requeued = 0;
  let failed = 0;
  for (const job of expired) {
    const scan = await ctx.db
      .query("scans")
      .withIndex("by_legacy_id", (q) => q.eq("id", job.scanId))
      .unique();
    // The worker can die after committing the report but before settling the
    // job. Mirror a terminal scan rather than queueing a successful report or
    // failing it from the reaper.
    if (scan?.status === "done" || scan?.status === "failed") {
      await ctx.db.patch(job._id, {
        status: scan.status,
        leaseUntil: undefined,
        workerId: undefined,
        lastError: undefined,
        updatedAt: now,
        finishedAt: now,
      });
      await collectArtifacts(ctx, job.scanId).catch(() => {});
      continue;
    }
    if (job.attempts >= job.maxAttempts) {
      await deadLetter(ctx, job, "worker lease expired and retry budget is exhausted", now);
      failed += 1;
      continue;
    }
    await ctx.db.patch(job._id, {
      status: "queued",
      runAfter: now,
      leaseUntil: undefined,
      workerId: undefined,
      lastError: "worker lease expired — retrying",
      updatedAt: now,
    });
    if (scan && scan.status !== "done" && scan.status !== "failed") {
      await ctx.db.patch(scan._id, {
        status: "queued",
        error: "The scan worker restarted — retrying automatically.",
        startedAt: undefined,
        updatedAt: now,
      });
    }
    requeued += 1;
  }
  return { requeued, failed };
}

/** Exposed for operators/tests; the cron calls the helper directly. */
export const requeueExpired = internalMutation({
  args: { limit: v.optional(v.number()) },
  handler: async (ctx, { limit }) => recoverExpiredJobs(ctx, limit ?? 50),
});

export const get = internalQuery({
  args: { scanId: v.string() },
  handler: async (ctx, { scanId }) => findJob(ctx, scanId),
});

/**
 * Soft admission signal for the HTTP tier. `limit` is the cap, so the query
 * stops reading once it knows the queue is full. This is deliberately not a
 * hard gate inside the insert: a reservation queue that rejects at the exact
 * boundary is worse than a tiny overshoot, and the worker is sized for the
 * cap anyway.
 */
export const stats = internalQuery({
  args: { limit: v.number() },
  handler: async (ctx, { limit }) => {
    const cap = Math.max(1, Math.min(limit, 2_000));
    // `by_status_runAfter` is ordered by runAfter, so the first queued row
    // is the one that has been waiting longest.
    const queued = await ctx.db
      .query("scan_jobs")
      .withIndex("by_status_runAfter", (q) => q.eq("status", "queued"))
      .take(cap);
    const running = await ctx.db
      .query("scan_jobs")
      .withIndex("by_status_runAfter", (q) => q.eq("status", "running"))
      .take(cap);
    return {
      queued: queued.length,
      oldestQueuedAt: queued[0]?.runAfter ?? null,
      running: running.length,
    };
  },
});

export const depth = internalQuery({
  args: { limit: v.number() },
  handler: async (ctx, { limit }) => {
    const queued = await ctx.db
      .query("scan_jobs")
      .withIndex("by_status_runAfter", (q) => q.eq("status", "queued"))
      .take(Math.max(1, Math.min(limit, 2_000)));
    return queued.length;
  },
});
