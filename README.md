# Loopguard

Security review for vibe-coded apps. Paste a project folder (or drop a zip) and a
real pipeline scans it: deterministic scanners plus an AI red/blue/judge analyst
produce a risk score, a verdict, and per-finding fixes in plain English.

There is **no sign-in**. A browser gets an anonymous cookie and its scans belong
to it, so reports stay private without an account system.

## Layout

```
apps/web              Next.js UI + API, and the scan pipeline itself
  src/lib/pipeline    extract → repo map → scanners → analyst → persist
  src/lib/plain-english  deterministic what/why/fix text for every finding
  src/lib/zip         dependency-free ZIP writer for pasted folders
packages/db           Prisma schema + client (Postgres)
packages/core         Shared types, zod schemas, normalize/dedupe, risk score
packages/scanners     Secrets (binary or regex/entropy), Semgrep, lockfile advisories, Nuclei
packages/analyst      Pluggable analyst: OpenRouter (Red/Blue/Judge), HackerBuddy-style
                      agentic loop, and an offline heuristic fallback
fixtures/vuln-app     Intentionally vulnerable demo target (NEVER deploy)
```

## How a scan flows

1. `POST /api/scans` accepts a `.zip` **or** many files with relative paths (a
   pasted folder, zipped server-side by `src/lib/zip.ts`).
2. The archive is stored on the `Scan` row and the response returns immediately.
3. The pipeline runs *after* the response, inside the same invocation, via
   `after()`. It reads the bytes back from the row, extracts them (zip-slip and
   decompression-bomb hardened), maps the repo, runs the scanners, then the
   analyst.
4. Every step is written to `ScanEvent` as it happens, and findings are written
   to `Finding` — enriched with the plain-English layer, so the report can never
   show a row that is only a CWE and a file path.
5. The archive is then deleted from the row: uploaded source code is not kept.
6. The report page replays the stored transcript and tails `ScanEvent` for new
   rows. Status is polled from the database, so a pipeline that dies mid-scan
   still terminates the client's stream instead of leaving it open forever.

**Why everything lives in Postgres:** on serverless there is no long-lived
process, and no in-memory state or pub/sub subscriber survives between
invocations. Rows are the only thing that does, so they are both the live feed
and the permanent record.

## What actually runs in production

Serverless functions cannot install binaries, so the deployed scanners are the
pure-JavaScript ones:

| Check | Hosted | Notes |
|---|---|---|
| Secrets (regex + entropy, CWE-798) | yes | embedded secret rules, with false-positive filters |
| Dependency advisories | yes | parses `package-lock.json` for known advisories |
| Semgrep SAST | no | binary required; reported as skipped in the transcript |
| gitleaks | no | binary preferred, regex scanner used instead |
| Nuclei live DAST | no | needs to boot and attack the app; reported as skipped |

Every skipped tool is written into the scan transcript by name. Nothing is
silently reported as clean.

**No API key is required.** With `OPENROUTER_API_KEY` empty the offline analyst
runs and each finding still gets what/why/fix text derived from the scanner's own
evidence. Findings the AI writes itself take precedence when it runs.

## Local dev

```bash
cp .env.example .env      # defaults match the docker compose below
docker compose up -d      # Postgres (Redis is no longer needed)
npm install               # also generates the Prisma client
npm run db:push           # create tables
npm run dev:web           # UI on :3000
```

Scan the demo target:

```bash
cd fixtures/vuln-app && zip -r ../../vuln-app.zip . && cd ../..
# then upload vuln-app.zip at /scan/new, or paste the folder itself
```

Optionally install `gitleaks` and `semgrep` locally to exercise those paths —
both get skipped with an explicit transcript line when absent.

## Trials & paywall

The 3-free-scan gate is enforced **server-side** in `apps/web/src/app/api/scans/route.ts`,
counting completed scans for the visitor against `FREE_SCAN_LIMIT` in the
database. The 4th upload gets a paywall modal with a waitlist capture. Checkout
can be added later without touching the gate.

## Deploy (Vercel)

This is an npm-workspaces monorepo, so the Next app is **not** at the repository
root. That single fact drives the whole setup:

1. Create a Postgres database (Neon, Supabase, or the Vercel Marketplace) and
   copy its connection string.
2. Push this repository to GitHub, then import it in Vercel.
3. **Set the project's Root Directory to `apps/web`.** Without this Vercel looks
   for a Next app at the root, finds none, and deploys something that cannot
   serve the app or its API routes. Vercel installs from the workspace root
automatically, so the other packages build normally.
4. Add the environment variables: `DATABASE_URL` (the connection string) and
   `APP_URL` (your deployment URL). Nothing else is required.
5. Push the schema once against that database:
   ```bash
   DATABASE_URL="<the same string>" npm run db:push
   ```
6. Verify `GET /api/health` returns `{"ok":true}`.

Notes that matter for this target:

- **Uploads are capped at `MAX_UPLOAD_MB` (default 4)** because serverless request
  bodies are capped around 4.5 MB. Raising it needs direct-to-blob uploads.
- **Scans are bounded by `maxDuration` (60s)** on the scan and event routes. That
  is within every hosting plan's limit; a value above the plan's cap fails the
  deploy.
- **Don't set `ENABLE_LIVE_DAST=1`.** Spawning processes is not possible in a
  function, and executing uploaded code there would be wrong even if it were.
- **Prisma needs the Linux engine target.** `binaryTargets` in
  `packages/db/prisma/schema.prisma` includes `rhel-openssl-3.0.x` because Vercel
  functions run on Amazon Linux. Without it the deploy succeeds and then every
  query fails with "Query engine binary for current platform could not be found".

## Safety notes

- Zip extraction is hardened (path traversal, entry count, uncompressed and
  per-file size caps) and so is the zip *writer* used for folder uploads.
- Reports are scoped to the visitor cookie that started the scan. Unscoped access
  returns 404 so scan ids cannot be enumerated.
- `fixtures/vuln-app` is intentionally vulnerable — never deploy it, never point
  it at real services.
