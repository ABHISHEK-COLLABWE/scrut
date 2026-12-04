import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const schema = read("../convex/schema.ts");
const jobs = read("../convex/functions/jobs.ts");
const scans = read("../convex/functions/scans.ts");
const chunks = read("../convex/functions/chunks.ts");
const health = read("../convex/functions/_health.ts");
const runner = read("../apps/web/src/lib/scan-runner.ts");
const dispatch = read("../apps/web/src/lib/scan-dispatch.ts");
const worker = read("../scripts/scan-worker.ts");
const pipeline = read("../apps/web/src/lib/pipeline/index.ts");
const singleRoute = read("../apps/web/src/app/api/scans/route.ts");
const chunkedRoute = read("../apps/web/src/app/api/scans/chunked/route.ts");
const queue = read("../apps/web/src/lib/queue.ts");

describe("durable scan queue schema", () => {
  it("stores attempts, schedule, lease and finisher in their own table", () => {
    const table = schema.slice(schema.indexOf("scan_jobs: defineTable"), schema.indexOf("scan_chunks: defineTable"));
    for (const field of [
      "scanId: v.string()",
      "ownerId: v.string()",
      "status: v.string()",
      "attempts: v.number()",
      "maxAttempts: v.number()",
      "runAfter: v.number()",
      "leaseUntil: v.optional(v.number())",
      "workerId: v.optional(v.string())",
      "finishedAt: v.optional(v.number())",
    ]) {
      expect(table).toContain(field);
    }
    expect(table).toContain('by_status_runAfter');
    expect(table).toContain('by_status_lease');
    expect(table).toContain('by_scan');
  });
});

describe("atomic enqueue", () => {
  it("is idempotent and inserts in the scan mutation", () => {
    expect(jobs).toContain("export async function enqueueJob(");
    expect(jobs).toContain("if (existing) return;");
    expect(jobs).toContain('ctx.db.insert("scan_jobs"');
    expect(scans).toContain('if (a.status === "queued")');
    expect(scans).toContain("await enqueueJob(ctx, { scanId: id, ownerId: a.ownerId");
    // A chunked finalize promotes the row and enqueues in the same mutation.
    expect(chunks).toContain("await enqueueJob(ctx, {");
  });
});

describe("claim, lease and retry", () => {
  it("claims the oldest ready job and increments its attempt", () => {
    expect(jobs).toContain("export const claimNext = internalMutation");
    expect(jobs).toContain('q.eq("status", "queued").lte("runAfter", now)');
    expect(jobs).toContain("const attempt = job.attempts + 1;");
    expect(jobs).toContain("leaseUntil: now + leaseMs");
    expect(jobs).toContain("workerId,");
  });

  it("heartbeat is owner-checked and false after lease loss", () => {
    expect(jobs).toContain("job.status !== \"running\" || job.workerId !== workerId");
    expect(jobs).toContain("leaseUntil: now + leaseMs");
    expect(runner).toContain("data.jobs");
    expect(runner).toContain(".heartbeat(job.scanId, options.workerId, job.leaseMs)");
    expect(runner).toContain("leaseLost = true");
    expect(runner).toContain("controller.abort(");
  });

  it("retries with backoff and preserves the archive until the budget is spent", () => {
    expect(jobs).toContain("if (job.attempts >= job.maxAttempts)");
    expect(jobs).toContain("runAfter: now + Math.max(0, delayMs)");
    expect(jobs).toContain("deadLetter(ctx, job, error, now)");
    expect(pipeline).toContain("preserveForRetry = true;");
    // A committed report must survive a lost mutation response.
    expect(pipeline).toContain('if (settled?.status === "done") return;');
    expect(pipeline).toContain("if (!preserveForRetry) {");
    expect(pipeline).toContain("if (objectGone) await data.scans.clearArchive(scanId)");
    // Retry must not delete the storage rows it needs to read again.
    const retryBlock = pipeline.slice(
      pipeline.indexOf("if (aborted || retryable)"),
      pipeline.indexOf("console.error(`[scan ${scanId}] failed:")
    );
    expect(retryBlock).not.toContain("clearArchive");
    expect(retryBlock).not.toContain("removeByScan");
  });

  it("a dead job fails the scan and collects its bytes", () => {
    expect(jobs).toContain("async function deadLetter");
    expect(jobs).toContain('error: "This scan could not be completed. Start it again."');
    expect(jobs).toContain("await collectArtifacts(ctx, job.scanId)");
    expect(jobs).toContain("await ctx.storage.delete(chunk.storageId)");
    // Convex cannot delete an S3 object; leave the key for the archive sweep.
    expect(jobs).not.toContain("archiveKey: undefined");
  });
});

describe("crash recovery", () => {
  it("requeues expired leases and mirrors a report that already finished", () => {
    expect(jobs).toContain("export async function recoverExpiredJobs");
    expect(jobs).toContain('q.eq("status", "running").lt("leaseUntil", now)');
    expect(jobs).toContain('scan?.status === "done" || scan?.status === "failed"');
    expect(jobs).toContain("worker lease expired — retrying");
  });

  it("the cron reaper recovers jobs before settling stale uploads", () => {
    const reap = health.slice(health.indexOf("export const reap"), health.indexOf("export const pruneEvents"));
    expect(reap).toContain("await recoverExpiredJobs(ctx, 50)");
    expect(reap).toContain('for (const status of ["queued", "running"]');
    expect(reap).toContain("await enqueueJob(ctx, { scanId: row.id, ownerId: row.ownerId");
    expect(reap).toContain('staleBatch(ctx, "uploading", cutoff)');
  });
});

describe("worker lifecycle", () => {
  it("claims, heartbeats, settles and shuts down cleanly", () => {
    expect(worker).toContain("await data.jobs.claimNext(WORKER_ID, LEASE_MS)");
    expect(worker).toContain("runClaimedScan(job, {");
    expect(worker).toContain("heartbeatMs: HEARTBEAT_MS");
    expect(worker).toContain("timeoutMs: SCAN_TIMEOUT_MS");
    expect(worker).toContain("SIGTERM");
    expect(worker).toContain("SIGINT");
    expect(worker).toContain("controller.abort(");
    expect(worker).toContain("health server");
    expect(worker).toContain("NEXT_PUBLIC_CONVEX_URL");
    expect(worker).toContain("lastPollAgeSeconds");
    expect(worker).toContain("lastClaimErrorAgeSeconds");
    expect(worker).toContain("jobsClaimed");
    expect(worker).toContain("jobsSettled");
    // Poll freshness must mean "Convex answered", not "the process looped".
    const claimAt = worker.indexOf("job = await data.jobs.claimNext");
    const pollAt = worker.indexOf("lastPollAt = Date.now();", claimAt);
    expect(pollAt).toBeGreaterThan(claimAt);
    expect(worker).toContain("lastClaimErrorAt = null;");
  });

  it("the runner writes terminal state from the scan row, not from absence of a throw", () => {
    expect(runner).toContain('scan?.status === "done"');
    expect(runner).toContain('scan?.status === "failed"');
    expect(runner).toContain("data.jobs.complete(job.scanId, options.workerId)");
    expect(runner).toContain("data.jobs.retry(");
    expect(runner).toContain("data.jobs.fail(");
    expect(runner).toContain("attemptTimeoutMs");
    expect(runner).toContain("scan attempt timed out");
  });
});

describe("web tier owns no scan execution in production", () => {
  it("routes enqueue, while the dev-only inline fallback is explicit", () => {
    expect(dispatch).toContain('return process.env.SCAN_INLINE_WORKER !== "0";');
    expect(dispatch).toContain('if (process.env.VERCEL || process.env.NODE_ENV === "production") return false;');
    expect(dispatch).toContain("data.jobs.claimScan(scanId");
    expect(singleRoute).toContain("dispatchInlineScan(scan.id");
    expect(chunkedRoute).toContain("dispatchInlineScan(scanId");
    expect(singleRoute).not.toContain("processScanJob(");
    expect(chunkedRoute).not.toContain("processScanJob(");
  });
});

describe("admission backpressure", () => {
  it("allows one live scan and refuses before reading bytes when the queue is full", () => {
    expect(scans).toContain('for (const status of ["uploading", "queued", "running"]');
    expect(scans).toContain("active >= a.activeLimit");
    expect(queue).toContain("SCAN_QUEUE_MAX_DEPTH");
    expect(queue).toContain('status: 503, headers: { "Retry-After": "60"');
    expect(singleRoute).toContain("if (await queueIsFull()) return queueBusyResponse();");
    expect(chunkedRoute).toContain("if (await queueIsFull()) return queueBusyResponse();");
    // Depth alone cannot distinguish a busy worker from a dead one.
    expect(jobs).toContain("export const stats = internalQuery");
    expect(jobs).toContain("oldestQueuedAt: queued[0]?.runAfter ?? null");
    // Both archive shapes must answer the active-race with 429, not a free-limit 402.
    expect(singleRoute.match(/created\.reason === "active_limit"/g)).toHaveLength(2);
  });
});
