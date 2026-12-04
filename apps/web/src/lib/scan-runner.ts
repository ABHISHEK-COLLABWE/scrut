import { data } from "@scrut/db";
import { processScanJob } from "./pipeline/index.js";

/** The minimal claim record the queue returns. */
export interface ClaimedScan {
  scanId: string;
  ownerId: string;
  attempt: number;
  maxAttempts: number;
  leaseMs: number;
}

export interface RunClaimedOptions {
  workerId: string;
  heartbeatMs: number;
  /** Wall-clock ceiling for one attempt; defaults to 10 minutes. */
  timeoutMs?: number;
  /** Parent shutdown signal; aborting asks the pipeline to stop safely. */
  signal?: AbortSignal;
}

export type ScanRunResult = "done" | "retry" | "failed" | "lost";

function backoffMs(attempt: number): number {
  const base = Math.min(60_000, 2_000 * 2 ** Math.max(0, attempt - 1));
  return base + Math.floor(Math.random() * 1_000);
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Execute one claimed job and settle its queue row.
 *
 * The pipeline is allowed to throw for retryable failures (and for an abort);
 * this function translates that into a queued retry. It deliberately does not
 * try to infer success from the absence of an exception: it reads the scan row
 * the pipeline wrote, so a partially completed run cannot be marked done.
 */
export async function runClaimedScan(
  job: ClaimedScan,
  options: RunClaimedOptions
): Promise<ScanRunResult> {
  const controller = new AbortController();
  let leaseLost = false;
  let timedOut = false;
  let heartbeatBusy = false;
  const onParentAbort = () => controller.abort(new Error("worker shutting down"));
  if (options.signal?.aborted) onParentAbort();
  else options.signal?.addEventListener("abort", onParentAbort, { once: true });

  const timer = setInterval(() => {
    if (heartbeatBusy || leaseLost) return;
    heartbeatBusy = true;
    void data.jobs
      .heartbeat(job.scanId, options.workerId, job.leaseMs)
      .then((ok) => {
        if (!ok) {
          leaseLost = true;
          controller.abort(new Error("scan lease lost"));
        }
      })
      .catch((err) => {
        // A transient Convex failure is not proof the lease is gone. The
        // next tick retries; if the lease really expired, the claim mutation
        // will say so.
        console.error(`[scan ${job.scanId}] heartbeat failed:`, errorText(err));
      })
      .finally(() => {
        heartbeatBusy = false;
      });
  }, Math.max(1_000, options.heartbeatMs));
  timer.unref?.();

  // A provider call can hang forever; the lease heartbeat would happily keep
  // the job alive and block the slot. Bound the attempt, then let the queue
  // back off and retry. Clamp so a typo cannot create an hour-long slot or a
  // one-second retry storm.
  const requestedTimeout = options.timeoutMs ?? 10 * 60_000;
  const attemptTimeoutMs = Number.isFinite(requestedTimeout)
    ? Math.max(60_000, Math.min(30 * 60_000, requestedTimeout))
    : 10 * 60_000;
  const timeoutTimer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error("scan attempt timed out"));
  }, attemptTimeoutMs);
  timeoutTimer.unref?.();

  const settleRetry = async (err: unknown, delayMs: number): Promise<ScanRunResult> => {
    try {
      const res = await data.jobs.retry(
        job.scanId,
        options.workerId,
        errorText(err),
        delayMs
      );
      return res.retried ? "retry" : "failed";
    } catch (dbErr) {
      // Leave the job running with its lease; the Convex reaper will recover
      // it once the lease expires. Crashing the worker here would only lose
      // the remaining slots too.
      console.error(`[scan ${job.scanId}] could not requeue:`, errorText(dbErr));
      return "retry";
    }
  };

  try {
    await processScanJob(
      { scanId: job.scanId },
      controller.signal,
      { attempt: job.attempt, maxAttempts: job.maxAttempts }
    );

    const scan = await data.scans.get(job.scanId);
    if (scan?.status === "done") {
      const owned = await data.jobs.complete(job.scanId, options.workerId);
      return owned ? "done" : "lost";
    }
    if (scan?.status === "failed") {
      await data.jobs.fail(job.scanId, options.workerId, scan.error ?? "scan failed");
      return "failed";
    }
    // The pipeline returns after asking for a retry (scan queued), or a
    // future change returned without settling anything. Both are safer as a
    // retry than as a false success.
    return settleRetry(new Error("pipeline returned without a terminal scan state"), backoffMs(job.attempt));
  } catch (err) {
    if (leaseLost) return "lost";
    // A shutdown abort is not a failed scan: release immediately so another
    // worker can pick it up. Other errors use exponential backoff.
    const delay = options.signal?.aborted ? 0 : backoffMs(job.attempt);
    console.error(
      `[scan ${job.scanId}] attempt ${job.attempt}/${job.maxAttempts} failed${timedOut ? " (timed out)" : ""}:`,
      errorText(err)
    );
    return settleRetry(err, delay);
  } finally {
    clearInterval(timer);
    clearTimeout(timeoutTimer);
    options.signal?.removeEventListener("abort", onParentAbort);
  }
}
