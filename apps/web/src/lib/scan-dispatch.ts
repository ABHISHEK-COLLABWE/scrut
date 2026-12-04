import { after } from "next/server";
import { randomUUID } from "node:crypto";
import { data } from "@scrut/db";
import { runClaimedScan } from "./scan-runner.js";

const INLINE_LEASE_MS = 90_000;
const INLINE_HEARTBEAT_MS = 15_000;

/**
 * Local development convenience only.
 *
 * Production uses the standalone worker (`npm run worker`). Vercel functions
 * cannot host a durable consumer, so they must never run the pipeline inside
 * `after()`: that was the 300-second failure mode. A developer without the
 * worker can opt in explicitly with SCAN_INLINE_WORKER=1, or get it
 * automatically outside production on a non-Vercel host.
 */
export function inlineWorkerEnabled(): boolean {
  // Production must never execute a scan in the web process, even if an
  // operator sets the opt-in flag by mistake: a second consumer would race
  // the real worker and a platform recycle would kill the scan again.
  if (process.env.VERCEL || process.env.NODE_ENV === "production") return false;
  return process.env.SCAN_INLINE_WORKER !== "0";
}

/**
 * Run a just-enqueued scan in this process for local dev. The queue claim is
 * still used, so if a real worker wins the race this is a no-op and the scan
 * never runs twice.
 */
export function dispatchInlineScan(scanId: string, onSettled?: () => void): void {
  if (!inlineWorkerEnabled()) return;
  after(async () => {
    const workerId = `inline:${process.pid}:${randomUUID()}`;
    try {
      const job = await data.jobs.claimScan(scanId, workerId, INLINE_LEASE_MS);
      if (!job) return;
      await runClaimedScan(job, {
        workerId,
        heartbeatMs: INLINE_HEARTBEAT_MS,
      });
    } catch (err) {
      console.error(`[scan ${scanId}] inline worker failed`, err);
    } finally {
      onSettled?.();
    }
  });
}
