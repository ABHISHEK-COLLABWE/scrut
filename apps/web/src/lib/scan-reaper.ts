import { data } from "@vibesec/db";
import { deleteArchive } from "./archive-store";

/**
 * Reaper for scans outliving their worker.
 *
 * The scan pipeline runs inside a serverless invocation (Vercel
 * `maxDuration: 300`), and its own `finally` is the ONLY code that transitions a
 * row out of `running`/`queued` and cleans its chunks and stored object. When
 * the platform kills the invocation mid-run, that cleanup never happens: the
 * row stays `running` forever, the dashboard spins on it, delete refuses it
 * with 409, and its slice rows plus (for bucket installs) its S3 object leak.
 *
 * Nothing in the app reaps those — until now. This module is the
 * process-independent cleanup, sized to be called from a cron-level surface
 * (the daily health ping, or the Convex `_health` analog). It is idempotent:
 * every write re-checks the status in its WHERE clause, so it never stomps a
 * run that came back to life between the read and the write.
 *
 * The staleness budget is told by SCAN_TIMEOUT_MS (documented in the env
 * template), floored at 6 minutes — comfortably above the 300s maxDuration so
 * a live run's quiet stretches never read as death.
 */

const CANNED_FAILURE =
  "scan interrupted — the worker died mid-run; start it again.";

const DEFAULT_BUDGET_MS = 10 * 60 * 1000;
const MIN_BUDGET_MS = 6 * 60 * 1000;
const MAX_BUDGET_MS = 24 * 60 * 60 * 1000;

export function staleBudgetMs(): number {
  const configured = Number(process.env.SCAN_TIMEOUT_MS);
  const budget = Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_BUDGET_MS;
  return Math.min(Math.max(budget, MIN_BUDGET_MS), MAX_BUDGET_MS);
}

export interface ReaperSummary {
  /** Stale `queued`/`running` rows flipped to `failed`. */
  flipped: number;
  /** Stale `uploading` rows (abandoned chunked intakes) deleted. */
  abandoned: number;
}

/** Flip, delete, and clean every row whose worker never finished the job. */
export async function reapStaleScans(now: Date = new Date()): Promise<ReaperSummary> {
  const staleBefore = new Date(now.getTime() - staleBudgetMs());

  // Stale in-flight rows: the worker is gone. Capture their stored-object keys
  // first — the flip below clears `archiveKey`, and the object does not
  // cascade off the row the way chunks do.
  const dying = await data.scans.findStale(["queued", "running"], staleBefore, 200);

  await Promise.all(
    dying
      .map((row) => row.archiveKey)
      .filter((key): key is string => Boolean(key))
      .map((key) =>
        deleteArchive(key).catch((err) =>
          console.error("[scan-reaper] orphaned archive", key, err)
        )
      )
  );

  // The status is re-checked inside the mutation so a row that resumed between
  // the find and the flip is never marked while its worker is alive. The
  // mutation also collects the dead run's slice storage.
  const flipped = await data.scans.failStale(
    dying.map((r) => r.id),
    CANNED_FAILURE
  );

  // Abandoned chunked intakes: `uploading` rows with no worker ever attached —
  // the owner navigated away or the intake itself died. Not a failure to
  // display: delete outright, slices included.
  const staleUploads = await data.scans.findStale(["uploading"], staleBefore, 200);
  const abandoned = await data.scans.deleteManyStale(
    staleUploads.map((r) => r.id),
    "uploading"
  );

  return { flipped, abandoned };
}

/**
 * Transcript retention: events past `retentionDays` are pruned. The repo's
 * reaper (Convex `_health.reap`) settles anything older than ten minutes, so
 * nothing live can reach this window; the prune is purely age-based.
 * Default window is 90 days; `0` disables the call (never prune).
 */
export async function pruneScanEvents(
  retentionDays = 90,
  now: Date = new Date()
): Promise<number> {
  if (retentionDays <= 0) return 0;
  const cutoff = new Date(now.getTime() - retentionDays * 24 * 60 * 60 * 1000);
  return data.events.pruneOlderThan(cutoff);
}
