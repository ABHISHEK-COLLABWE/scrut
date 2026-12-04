import { NextResponse } from "next/server";
import { data } from "@scrut/db";

/**
 * Soft backpressure for the scan queue.
 *
 * The worker is intentionally small and long-lived; letting the HTTP tier
 * accept an unbounded number of uploads only moves the outage to the worker
 * and to the storage bill. This gate refuses new work before bytes are read
 * when the queue is already deep. It is not a hard correctness boundary — a
 * few requests can race past it — but it keeps a spike from turning into a
 * multi-hour backlog.
 */
export function queueDepthLimit(): number {
  const raw = Number(process.env.SCAN_QUEUE_MAX_DEPTH);
  if (!Number.isFinite(raw)) return 500;
  return Math.min(5_000, Math.max(10, Math.floor(raw)));
}

/** Fail open on a metrics read error: a Convex blip must not block uploads. */
export async function queueIsFull(): Promise<boolean> {
  const limit = queueDepthLimit();
  try {
    return (await data.jobs.depth(limit)) >= limit;
  } catch (err) {
    console.error("[queue] depth check failed", err);
    return false;
  }
}

export function queueBusyResponse(): NextResponse {
  return NextResponse.json(
    {
      error:
        "Scanning is busy right now. Your work is safe — try again in a minute.",
      code: "queue_full",
    },
    { status: 503, headers: { "Retry-After": "60", "Cache-Control": "no-store" } }
  );
}
