import { data } from "@vibesec/db";
import { providerApiKey, providerBaseUrl } from "@vibesec/analyst";
import { archiveStoreConfigured, deleteArchive, putArchive } from "./archive-store";
import { pruneScanEvents, reapStaleScans, type ReaperSummary } from "./scan-reaper";

/**
 * Identity-safe backend health, richer than `SELECT 1`.
 *
 * The daily cron pend `/api/health`, whose own contract is "free, fast, one
 * query" — it proves the database answers, and nothing else. The checks a
 * backend actually needs live here, BELOW the route: whether the pool is
 * serving, whether scans are stuck (the census the reaper feeds on), and — in
 * deep mode, meant for the cron cadence rather than a UI poke — object
 * storage, the analyst's vendor reach, and the reaper + retention passes
 * themselves.
 *
 * Nothing here returns or logs secret VALUES, and no user rows are read:
 * every query is an aggregate over statuses the row already exposes.
 */

export type ProbeState = "ok" | "error" | "unconfigured";

export interface BackendHealth {
  db: { ok: boolean; latencyMs: number | null };
  /** Census of scans that should not exist for long — the reaper's input. */
  stuck: { queued: number; running: number; oldestRunningMs: number | null };
  /** Only populated with `deep: true`; absent probes are simply omitted. */
  deep?: {
    s3: ProbeState;
    provider: ProbeState;
    reaper: ReaperSummary | null;
    prunedEvents: number;
  };
}

const PROBE_TIMEOUT_MS = 5_000;

async function probeDatabase(): Promise<BackendHealth["db"]> {
  const t0 = Date.now();
  try {
    await data.health.ping();
    return { ok: true, latencyMs: Date.now() - t0 };
  } catch {
    return { ok: false, latencyMs: null };
  }
}

async function probeStuckScans() {
  const ping = await data.health.ping();
  const oldestRunningMs =
    ping.oldestRunningAt != null ? Math.round(Date.now() - ping.oldestRunningAt) : null;
  return { queued: ping.queued, running: ping.running, oldestRunningMs };
}

/** Writable round trip: a tiny object put then deleted proves credentials. */
async function probeS3(): Promise<ProbeState> {
  if (!archiveStoreConfigured()) return "unconfigured";
  const key = `health/probe-${Date.now()}.txt`;
  const body = new Uint8Array([104, 101, 97, 108, 116, 104]); // "health"
  try {
    await putArchive(key, body);
    return "ok";
  } catch {
    return "error";
  } finally {
    await deleteArchive(key).catch(() => {});
  }
}

/**
 * Presence + reachability of the model gateway. Never returns or logs the key.
 *
 * A key alone is not enough here: the gateway is a separate service, and a
 * deployment that points AI_BASE_URL at a host it cannot reach looks configured
 * while every scan runs without a red team. The roster fetch is the cheapest
 * honest test of both.
 */
async function probeProvider(): Promise<ProbeState> {
  const key = providerApiKey();
  if (!key) return "unconfigured";
  try {
    const res = await fetch(`${providerBaseUrl()}/models`, {
      headers: { authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    return res.ok ? "ok" : "error";
  } catch {
    return "error";
  }
}

export async function backendHealth(opts: { deep?: boolean } = {}): Promise<BackendHealth> {
  const [db, stuck] = await Promise.all([probeDatabase(), probeStuckScans().catch(() => ({ queued: -1, running: -1, oldestRunningMs: null }))]);

  if (!opts.deep) return { db, stuck };

  const [s3, provider, reaper] = await Promise.all([
    probeS3().catch((): ProbeState => "error"),
    probeProvider().catch((): ProbeState => "error"),
    // The reaper runs with the deep pass: the daily cadence is exactly the
    // expected visit frequency for rows that died the day before.
    reapStaleScans().catch((err): ReaperSummary | null => {
      console.error("[health] reaper failed", err);
      return null;
    }),
  ]);
  const prunedEvents = await pruneScanEvents()
    .catch((err): number => {
      console.error("[health] event pruning failed", err);
      return -1;
    });

  return { db, stuck, deep: { s3, provider, reaper, prunedEvents } };
}
