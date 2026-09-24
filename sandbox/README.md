# LoopGuard Sandbox Worker

A disposable, isolated runtime that boots an **uploaded, untrusted app** and
lets the live-DAST pass attack it — so the web app never has to run attacker
code inside its own serverless function.

## Why this exists

Running the upload means running attacker-supplied code. Inside a Vercel
function that is unacceptable: the child shares the runtime's network namespace
with the database route, and no env allowlist can fix a shared kernel. The
worker exists to make that sentence false:

| Property | Web function | Sandbox worker |
|---|---|---|
| Boots untrusted code | ❌ refused (guarded) | ✅ its only job |
| Holds platform secrets | yes | **none mounted, none in image** |
| Can reach Postgres/Redis | yes | **no route** (private network off) |
| Lifetime | long-lived service | one scan, then destroyed |
| Blast radius of a malicious upload | the platform | one 256MB one-vCPU machine |

## API contract

```
POST /boot
  body: { "archive": "<base64 zip>" }        (≤ 20 MB compressed, same limits as /api/scans)
  resp: { "token": "<opaque one-time token>", "url": "http://<machine-ip>:<port>" }
  errors: 413 too large · 422 not bootable · 429 already busy

POST /attack
  headers: Authorization: Bearer <token>
  body: { "paths": ["/admin", "/api/users"], "methods": ["GET","POST"] }
  resp: { "raw": [ ...RawFinding[] (nuclei JSON, same shape as packages/scanners) ], "warnings": [] }

POST /teardown
  headers: Authorization: Bearer <token>
  resp: { "ok": true }
```

Rules baked into the worker:

- **One scan per machine.** The supervisor `fly machine run` spawns a fresh VM
  per request; `/boot` issues a single-use token; `/teardown` (or a 5-minute
  hard timeout, whichever comes first) destroys the machine. State cannot
  survive into the next scan because the machine no longer exists.
- **No secrets.** The image contains node + nuclei only. The app's env is
  generated (`PORT`, `NODE_ENV=production`, nothing else) — an uploaded
  `server.js` that prints `process.env` prints nothing worth having.
- **No ingress control.** The machine registers on the **private** Fly network
  only (`fly services` removed); the web app reaches it over
  `fly-<org>.internal` via mTLS-less 6PN. The public internet cannot reach the
  target at all, so DAST traffic never touches a real third party.
- **Egress is allowed but the machine is worthless**: a malicious app that
  phones home reveals nothing and owns nothing. (A future hardening adds an
  egress allowlist at the Fly network policy layer.)

## Deploy (one-time, ~5 minutes)

```bash
cd sandbox
fly launch --no-deploy --name loopguard-sandbox --org <your-org>   # answers: no DB, no Redis
fly status          # note the app name; the web app needs it as DAST_SANDBOX_APP
fly deploy          # builds the Dockerfile in this directory
```

The per-scan machine is **not** this app's machine — the supervisor API spawns
one-shot machines:

```bash
# what the web app does on each DAST scan (flyctl shown for clarity):
fly machine run <image> --app loopguard-sandbox \
  --vm-size shared-cpu-1x --memory 256 \
  --autostop=stop --schedule=5m \
  --network fly-process-group-private
```

In the web app (Vercel env):

```
ENABLE_LIVE_DAST=1
DAST_SANDBOX_URL=https://loopguard-sandbox.fly.dev   # or the .internal address
FLY_API_TOKEN=<a token scoped to the sandbox app only>
```

Without `DAST_SANDBOX_URL`, `bootLiveTarget()` **refuses to start live DAST in
production** — the guard in `packages/scanners/src/live-target.ts` throws, the
scan transcript says why, and the scan completes statically. To override for a
staging environment only, set `DAST_ALLOW_INSECURE=1` and accept that attacker
code runs beside your platform secrets.

## Local testing

```bash
cd sandbox && docker build -t loopguard-sandbox . && docker run -p 8080:8080 loopguard-sandbox
# then: DAST_SANDBOX_URL=http://localhost:8080 ENABLE_LIVE_DAST=1 npm run dev:web
```

## Cost

A `shared-cpu-1x` / 256MB machine runs for the length of one scan (~90s) plus
the 5-minute idle window: fractions of a cent per scan on Fly's usage billing.
The main app machine (the one `fly launch` creates) stays stopped unless used
directly for debugging.
