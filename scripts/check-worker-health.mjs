#!/usr/bin/env node
/**
 * Alert hook for a deployed worker.
 *
 *   npm run check:worker -- https://app.example.com https://worker.example.com
 *
 * Checks three things a process-level health check cannot:
 *   1. the web tier can still reach Convex,
 *   2. a queue exists and is not ageing past the alert threshold,
 *   3. the worker's event loop is still polling, not merely listening.
 *
 * Wire the command into your uptime monitor or host cron. Exit code 0 means
 * healthy; 1 means page someone; 2 means the command was misconfigured.
 *
 * Optional environment:
 *   SCAN_QUEUE_ALERT_SEC=900       oldest queued job before failure
 *   SCAN_WORKER_POLL_STALE_SEC=60  worker poll-age before failure
 */

const webBase = (process.argv[2] || process.env.APP_URL || "").replace(/\/$/, "");
const workerBase = (process.argv[3] || process.env.WORKER_HEALTH_URL || "").replace(/\/$/, "");

if (!webBase || !workerBase) {
  console.error("usage: node scripts/check-worker-health.mjs <app-url> <worker-health-url>");
  console.error("   or: APP_URL=... WORKER_HEALTH_URL=... npm run check:worker");
  process.exit(2);
}

const queueAlertSec = Number(process.env.SCAN_QUEUE_ALERT_SEC ?? 900);
const pollStaleSec = Number(process.env.SCAN_WORKER_POLL_STALE_SEC ?? 60);
const failures = [];

function ok(label, detail = "") {
  console.log(`  ✓ ${label}${detail ? ` (${detail})` : ""}`);
}
function fail(label, detail) {
  failures.push(label);
  console.error(`  ✗ ${label}: ${detail}`);
}

async function json(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

console.log("worker-health:");

try {
  const web = await json(`${webBase}/api/health`);
  if (web.ok !== true) {
    fail("web", `health not ok: ${JSON.stringify({ ok: web.ok, db: web.db })}`);
  } else {
    ok("web", `${web.totalMs ?? "?"}ms`);
  }

  const queue = web.queue;
  if (!queue || typeof queue.queued !== "number") {
    fail("queue", "health response has no queue metrics");
  } else if (queue.saturated === true) {
    fail("queue", `saturated at ${queue.queued}/${queue.limit}`);
  } else if (queue.queued > 0 && (queue.oldestQueuedAgeSec == null || queue.oldestQueuedAgeSec > queueAlertSec)) {
    fail(
      "queue",
      `${queue.queued} queued, oldest ${queue.oldestQueuedAgeSec ?? "unknown"}s > ${queueAlertSec}s`,
    );
  } else {
    ok("queue", `${queue.queued} queued, ${queue.running ?? "?"} running`);
  }
} catch (err) {
  fail("web", err.cause?.code || err.message);
}

try {
  const worker = await json(`${workerBase}/health`);
  if (worker.ok !== true) {
    fail("worker", "worker reports draining/not ready");
  } else if (typeof worker.lastPollAgeSeconds !== "number" || worker.lastPollAgeSeconds > pollStaleSec) {
    fail("worker", `last poll ${worker.lastPollAgeSeconds ?? "unknown"}s ago > ${pollStaleSec}s`);
  } else {
    ok("worker", `poll ${worker.lastPollAgeSeconds}s ago, ${worker.active ?? 0} active`);
  }
  if (worker.lastClaimErrorAgeSeconds != null && worker.lastClaimErrorAgeSeconds < 120) {
    console.warn(`  ! worker: last claim error ${worker.lastClaimErrorAgeSeconds}s ago`);
  }
} catch (err) {
  fail("worker", err.cause?.code || err.message);
}

if (failures.length > 0) {
  console.error(`worker-health: ${failures.length} check(s) failed`);
  process.exit(1);
}
console.log("worker-health: all checks passed");
