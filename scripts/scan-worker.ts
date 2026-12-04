/**
 * Standalone scan worker.
 *
 * Run this on a long-lived host (`npm run worker`), not on Vercel. It claims
 * durable jobs from Convex, heartbeats their leases, and executes the same
 * pipeline the app used to run inside `after()`. Multiple worker processes can
 * run safely: the Convex claim is a serializable mutation.
 *
 * Environment:
 *   CONVEX_URL / CONVEX_ADMIN_KEY   required
 *   AI_*                            required for real analysis
 *   UPLOAD_DIR                      scratch disk (defaults to OS temp)
 *   SCAN_WORKER_CONCURRENCY         parallel scans (default 1)
 *   SCAN_LEASE_MS                   lease length (default 90000)
 *   SCAN_HEARTBEAT_MS               lease heartbeat (default 15000)
 *   SCAN_WORKER_POLL_MS             idle poll (default 2000)
 *   SCAN_WORKER_HEALTH_PORT         optional HTTP health port
 */
import { createServer } from "node:http";
import { hostname } from "node:os";
import { randomUUID } from "node:crypto";
import { config as loadEnv } from "dotenv";
import { data } from "@scrut/db";
import { runClaimedScan } from "../apps/web/src/lib/scan-runner.js";

// Shell/deployment variables win over files in production. For local dev the
// app-specific file is the one that actually has the AI key, and it must win
// over the root .env (which carries the public deployment's Convex values).
const shellEnv = new Set(Object.keys(process.env));
loadEnv({ path: ".env", quiet: true });
const appFile = loadEnv({ path: "apps/web/.env.local", quiet: true }).parsed ?? {};
for (const [key, value] of Object.entries(appFile)) {
  if (!shellEnv.has(key)) process.env[key] = value;
}

// Fail at boot, not one claimed scan at a time: a worker with the wrong
// deployment URL or no admin key looks alive but can never settle a job.
const missing = [
  !process.env.CONVEX_URL && !process.env.NEXT_PUBLIC_CONVEX_URL ? "CONVEX_URL" : "",
  !process.env.CONVEX_ADMIN_KEY ? "CONVEX_ADMIN_KEY" : "",
].filter(Boolean);
if (missing.length > 0) {
  console.error(`[worker] missing required environment: ${missing.join(", ")}`);
  process.exit(1);
}

function intEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = Number(process.env[name]);
  if (!Number.isFinite(raw)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(raw)));
}

const CONCURRENCY = intEnv("SCAN_WORKER_CONCURRENCY", 1, 1, 16);
const LEASE_MS = intEnv("SCAN_LEASE_MS", 90_000, 30_000, 10 * 60_000);
const HEARTBEAT_MS = Math.min(
  intEnv("SCAN_HEARTBEAT_MS", 15_000, 5_000, 60_000),
  Math.floor(LEASE_MS / 3)
);
const POLL_MS = intEnv("SCAN_WORKER_POLL_MS", 2_000, 250, 60_000);
const SCAN_TIMEOUT_MS = intEnv("SCAN_TIMEOUT_MS", 10 * 60_000, 60_000, 30 * 60_000);
const HEALTH_PORT = intEnv("SCAN_WORKER_HEALTH_PORT", 0, 0, 65_535);
const WORKER_ID = `${hostname()}:${process.pid}:${randomUUID().slice(0, 8)}`;

let stopping = false;
const active = new Map<string, AbortController>();
const startedAt = Date.now();
let lastPollAt = startedAt;
let lastClaimErrorAt: number | null = null;
let jobsClaimed = 0;
let jobsSettled = 0;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function log(message: string, extra?: unknown) {
  const suffix = extra === undefined ? "" : ` ${JSON.stringify(extra)}`;
  console.info(`[worker ${WORKER_ID}] ${new Date().toISOString()} ${message}${suffix}`);
}

async function runSlot(slot: number): Promise<void> {
  while (!stopping) {
    let job: Awaited<ReturnType<typeof data.jobs.claimNext>> = null;
    try {
      job = await data.jobs.claimNext(WORKER_ID, LEASE_MS);
      // Only a successful round trip proves the queue is reachable. Updating
      // this before the call would make a dead Convex deployment look alive.
      lastPollAt = Date.now();
      lastClaimErrorAt = null;
    } catch (err) {
      lastClaimErrorAt = Date.now();
      console.error(`[worker ${WORKER_ID}] claim failed`, err);
      await sleep(POLL_MS);
      continue;
    }
    if (!job) {
      // Jitter prevents N idle workers from stampeding Convex at the same
      // millisecond after a quiet period.
      await sleep(POLL_MS + Math.floor(Math.random() * Math.min(1_000, POLL_MS)));
      continue;
    }
    if (stopping) {
      // The claim landed just as shutdown began. Release it immediately so a
      // surviving worker does not wait out the lease.
      await data.jobs.retry(job.scanId, WORKER_ID, "worker shutting down", 0).catch(() => {});
      continue;
    }

    jobsClaimed += 1;
    const controller = new AbortController();
    active.set(job.scanId, controller);
    log(`slot ${slot} claimed ${job.scanId} (attempt ${job.attempt}/${job.maxAttempts})`);
    try {
      const result = await runClaimedScan(job, {
        workerId: WORKER_ID,
        heartbeatMs: HEARTBEAT_MS,
        timeoutMs: SCAN_TIMEOUT_MS,
        signal: controller.signal,
      });
      log(`slot ${slot} settled ${job.scanId}: ${result}`);
    } catch (err) {
      // runClaimedScan handles expected failures; this is the last-resort
      // guard so one broken job cannot kill the whole worker process.
      console.error(`[worker ${WORKER_ID}] slot ${slot} crashed on ${job.scanId}`, err);
    } finally {
      active.delete(job.scanId);
      jobsSettled += 1;
    }
  }
}

function startHealthServer() {
  if (!HEALTH_PORT) return;
  const server = createServer((req, res) => {
    if (req.url !== "/health" && req.url !== "/healthz") {
      res.writeHead(404).end();
      return;
    }
    const body = JSON.stringify({
      ok: !stopping,
      workerId: WORKER_ID,
      concurrency: CONCURRENCY,
      active: active.size,
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
      lastPollAgeSeconds: Math.floor((Date.now() - lastPollAt) / 1000),
      lastClaimErrorAgeSeconds:
        lastClaimErrorAt === null ? null : Math.floor((Date.now() - lastClaimErrorAt) / 1000),
      jobsClaimed,
      jobsSettled,
    });
    res.writeHead(stopping ? 503 : 200, {
      "content-type": "application/json",
      "cache-control": "no-store",
    });
    res.end(body);
  });
  server.listen(HEALTH_PORT, () => log(`health server on :${HEALTH_PORT}`));
  return server;
}

async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  log(`${signal} received — draining ${active.size} active scan(s)`);
  for (const controller of active.values()) controller.abort(new Error("worker shutting down"));
  // Give the runners a bounded window to release leases and clean local files.
  const deadline = Date.now() + 25_000;
  while (active.size > 0 && Date.now() < deadline) await sleep(200);
  log(`shutdown complete (${active.size} still active)`);
  process.exit(active.size === 0 ? 0 : 1);
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("unhandledRejection", (reason) => {
  console.error(`[worker ${WORKER_ID}] unhandled rejection`, reason);
});

log(`starting (concurrency ${CONCURRENCY}, lease ${LEASE_MS}ms, heartbeat ${HEARTBEAT_MS}ms)`);
startHealthServer();
await Promise.all(Array.from({ length: CONCURRENCY }, (_, i) => runSlot(i + 1)));
