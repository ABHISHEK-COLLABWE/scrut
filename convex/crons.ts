import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

/**
 * Stuck-scan reaper (convex/functions/_health.ts#reap): hourly sweep that
 * flips scans whose worker never settled them — the Convex-native answer to the
 * same failure mode lib/scan-reaper.ts handles for S3-backed archives.
 * Idempotent by construction (re-checked status in every write), so
 * at-most-once scheduling is safe.
 */
crons.interval("reap-stale-scans", { seconds: 60 * 60 }, internal.functions._health.reap, {});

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
