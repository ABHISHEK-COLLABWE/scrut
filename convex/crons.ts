import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

/**
 * Stuck-scan reaper (convex/functions/_health.ts#reap): sweep that flips scans
 * whose worker never settled them, or an upload that stopped arriving, to a
 * visible failure — collecting the storage blobs that belong to each. Idempotent
 * by construction (re-checked status in every write), so at-most-once scheduling
 * is safe.
 *
 * Every five minutes, not hourly: the sweep's own staleness rule is ten minutes,
 * so an hourly cadence left a dead upload reading as "starting…" for up to
 * seventy minutes. The run is a handful of indexed reads, so the cadence costs
 * almost nothing.
 */
crons.interval("reap-stale-scans", { seconds: 60 * 5 }, internal.functions._health.reap, {});

/**
 * Transcript retention: events older than 90 days, pruned in bounded batches.
 * The cutoff is computed inside the mutation, not here — cron args are static.
 */
crons.daily(
  "prune-scan-events",
  { hourUTC: 4, minuteUTC: 0 },
  internal.functions._health.pruneEvents,
  {}
);

export default crons;
