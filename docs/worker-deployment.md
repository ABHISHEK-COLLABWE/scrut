# Deploying the scan worker

The web tier only authenticates, stores uploads, and enqueues a `scan_jobs`
row. The worker owns the long-running work: claim, assemble chunks, extract the
archive, run scanners, call the analyst, write findings, and reclaim storage.

That separation is why a Vercel-only deployment accepts uploads and never scans
them. The worker must run on a long-lived host with a writable scratch disk.

## What ships

- `Dockerfile.worker` — production-only dependencies, non-root user, health
  check, direct `jiti` entrypoint so `SIGTERM` reaches the drain path.
- `docker-compose.worker.yml` — read-only root, dropped capabilities, memory
  and PID limits, bounded logs, scratch volume, restart policy.
- `.env.worker.example` — the worker-only environment template.
- `scripts/check-worker-health.mjs` — queue-age and worker-poll alert hook.

The image contains the application source, workspace packages, generated Convex
client, and production `node_modules`. It contains no `.env` file and no
secrets. The worker reads secrets only from the process environment.

## 1. Configure

```bash
cp .env.worker.example .env.worker
```

Fill in at least:

| Variable | Required | Why |
|---|---|---|
| `CONVEX_URL` | yes | deployment the worker claims from |
| `CONVEX_ADMIN_KEY` | yes | every app function is internal |
| `AI_API_KEY` | recommended | without it the report is deterministic-only |
| `AI_BASE_URL` | recommended | OpenAI-compatible provider endpoint |
| `ARCHIVE_S3_*` | if configured | must match the web app's archive bucket |

Copy the AI model and red-team panel values from the web app's environment if
you use non-default models. `.env.worker` is gitignored.

## 2. Build and run

```bash
docker compose -f docker-compose.worker.yml up -d --build
curl -fsS http://127.0.0.1:8787/health
```

The health endpoint returns:

```json
{
  "ok": true,
  "workerId": "host:pid:id",
  "concurrency": 1,
  "active": 0,
  "uptimeSeconds": 42,
  "lastPollAgeSeconds": 0,
  "lastClaimErrorAgeSeconds": null,
  "jobsClaimed": 0,
  "jobsSettled": 0
}
```

`ok` is liveness, not queue health. `lastPollAgeSeconds` only advances on a
successful claim round trip, so an alive process that lost Convex still
fails the external check. A worker can be alive while the queue is ageing
because Convex is unreachable or the worker is not claiming.

Without Compose:

```bash
docker build -f Dockerfile.worker -t scrut-worker .
docker run -d --name scrut-worker --restart unless-stopped \
  --env-file .env.worker \
  -p 127.0.0.1:8787:8787 \
  -v scrut-scratch:/var/lib/scrut \
  --read-only --tmpfs /tmp:rw,noexec,nosuid,size=1g \
  --security-opt no-new-privileges:true --cap-drop ALL \
  --memory 4g --cpus 2 --pids-limit 256 \
  scrut-worker
```

For a non-container host, the equivalent is:

```bash
npm ci --omit=dev
set -a; . ./.env.worker; set +a
npm run worker
```

## 3. Put it behind a process supervisor

Use the host's native mechanism:

- **Railway / Render**: deploy from the Dockerfile, set the same environment,
  health check path `/health`, restart on failure.
- **Fly.io**: set the Dockerfile in `fly.toml`, internal port `8787`, one
  always-on machine, and a TCP/HTTP health check. Do not scale to zero while
  scans are expected.
- **VPS**: systemd or Compose with `restart: unless-stopped`; do not run the
  worker as root.
- **Kubernetes**: one replica minimum, `/health` liveness, `/health` readiness
  (the worker's endpoint is liveness-only; pair it with queue age), a
  PersistentVolume for `UPLOAD_DIR`, and a long `terminationGracePeriodSeconds`
  (at least 45s).

The worker handles `SIGTERM` by aborting active scans, releasing leases, and
cleaning local files. Give it at least 45 seconds before `SIGKILL`; the Compose
file uses `stop_grace_period: 45s`.

## 4. Alert on the queue, not just the process

Run this from your uptime monitor, a host cron, or a small scheduled job:

```bash
APP_URL=https://app.example.com \
WORKER_HEALTH_URL=https://worker.example.com \
npm run check:worker
```

Exit code `1` means page someone. It fails when:

- the web tier cannot reach Convex,
- the queue is saturated,
- a queued job is older than `SCAN_QUEUE_ALERT_SEC` (default 900s),
- the worker has not completed a successful claim round trip for
  `SCAN_WORKER_POLL_STALE_SEC` (default 60s), or
- the worker is draining.

A worker that is up but not claiming is the failure a plain TCP check misses.
Queue depth alone is not enough either: ten jobs behind a busy worker and ten
behind a dead one look the same until you look at the oldest queued age.

## 5. Isolation

Scanned archives are untrusted input. The worker is not a security boundary by
itself.

At minimum:

- non-root user;
- read-only root filesystem;
- writable scratch volume and `/tmp` only;
- all Linux capabilities dropped and `no-new-privileges`;
- CPU, memory, PID, and disk limits;
- no cloud metadata endpoint reachable;
- egress only to Convex, the AI provider, and the configured archive bucket;
- do not co-locate the worker with the web app or unrelated secrets;
- do not enable `ENABLE_LIVE_DAST` on a shared worker; DAST belongs on a
  disposable host.

For hostile or public workloads, prefer one disposable container per scan over
one long-lived worker with `SCAN_WORKER_CONCURRENCY > 1`. The queue is
idempotent, so a disposable consumer is safe.

## 6. Deploy and roll back

CI builds the image on every change and publishes it on `main` to:

```
ghcr.io/<owner>/<repo>/worker:<sha>
ghcr.io/<owner>/<repo>/worker:latest
```

Set `WORKER_DEPLOY_HOOK` to the host's deploy webhook to trigger a redeploy
after the image is published. If the variable is unset, CI still publishes the
image and skips the hook.

To roll back, point the host at the previous image SHA (or the previous
Compose build), not at `latest`. A worker redeploy drains active scans first;
jobs that lose their lease are retried by the queue.

## 7. Common failures

| Symptom | Check |
|---|---|
| uploads accepted, queue grows, no logs | worker not running, wrong `CONVEX_URL`, or `CONVEX_ADMIN_KEY` rejected |
| worker exits immediately | missing required environment; see the boot error |
| `/health` 200 but queue age rises | claim loop hung or Convex unreachable; check `lastPollAgeSeconds` |
| scans fail with "no uploaded archive" | chunk finalisation never completed, or cleanup ran too early |
| no findings, "AI skipped" | `AI_API_KEY` missing or provider returned 401/402 |
| disk full | lower `MAX_UPLOAD_MB`, raise `UPLOAD_DIR` volume, or reduce concurrency |

## Environment reference

```text
CONVEX_URL                 required
CONVEX_ADMIN_KEY           required
AI_API_KEY                 optional but report quality drops without it
AI_BASE_URL                optional
AI_MODEL / AI_MODEL_RT     optional overrides
ARCHIVE_S3_*               optional, must match web
UPLOAD_DIR                 /var/lib/scrut in the image
SCAN_WORKER_CONCURRENCY    1 by default
SCAN_WORKER_HEALTH_PORT    8787 in the image; 0 disables
SCAN_WORKER_POLL_MS        2000
SCAN_LEASE_MS              90000
SCAN_HEARTBEAT_MS          15000
SCAN_TIMEOUT_MS            600000 per attempt, clamped 60s–30m
```
