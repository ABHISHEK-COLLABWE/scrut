# Convex Backend Migration — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Supabase-hosted Postgres backend (Prisma) with a Convex-native backend while keeping the 15 Next.js API routes, the product behavior, and the measured performance profile intact, then retire Supabase.

**Architecture (user-picked: Convex-native):** The frontend talks to Convex directly — reactive `useQuery` subscriptions replace the 1200ms SSE pump and the `unstable_cache`/`revalidateTag` dashboard choreography, and chunk uploads POST straight to Convex `_storage` (removing the 4.5 MB platform body cap for large single uploads). Identity flows client→Convex as Clerk JWTs (`ConvexProviderWithClerk`, verified inside functions via `ctx.auth`). A small set of Next routes survives only where a Node-only SDK or edge rate-limiting is required (Dodo billing + webhook, Arcjet endpoints, health, waitlist, folder-paste zip). The scan pipeline runs as a Convex Node action (10-min ceiling replaces Vercel maxDuration 300). Schema/mutation functions still live in `convex/` with no unique constraints — every dedup pattern is index-lookup + `.unique()` inside one serializable transaction.

**Tech Stack:** Convex 1.49.x (`defineSchema`, validators, actions w/ `"use node"`), Next.js 15 App Router (existing), Clerk (identity at the Next seam), `ConvexHttpClient` server-side with admin key, `yauzl` for streaming unzip inside the action.

## Global Constraints

- Never push to `main` directly; all work local until all tests green; user gives explicit go for every push/deploy/data op (standing rule).
- Port 3000 belongs to the user's dev server — `npx convex dev` must be verified to not bind it; if the local backend binds 3000, stop and re-scope.
- Production env/destructive ops (Supabase deletion, Vercel env changes, Convex prod deploy) require an explicit user pick.
- Env-embedding changes need a deploy-carrier commit (Vercel auto-cancels "don't affect project" commits).
- `db:reporadar` remains Supabase-side only while Supabase is still active; after cutover it is retired.
- Measured baseline to preserve (from live-prod audit): e2e scan 172.3s (45.5s upload + 126.8s pipeline), SSE tick 1200ms, cumulative `writeMs` telemetry, ≤3.5 MiB chunk rows, 500 MB ceiling, MAX_SEQ ≈ 143.
- **No secrets in code/logs**; Convex deploy keys go to Vercel/Vault envs only.

## Decisions locked by docs (2026-10-31)

1. No unique constraints in Convex → every "unique" (user email/clerkId, `(scanId, seq)`, `(scanId, dedupeKey)`, waitlist email, `dodoCustomerId`) is an **index + read + conditional write inside one serializable mutation**. This is race-safe (muts are serializable with auto-retry) and *improves* on P2002-catch patterns.
2. Document field limit 1 MiB → chunk content CANNOT be `v.bytes()` in a document → each chunk is a `_storage` object; a metadata doc `(id, scanId, seq, storageId, size, createdAt)` indexes it; contiguity check reads sizes from `_storage` metadata.
3. Legacy `Bytes` fallback shape (`Scan.archive`) has no Convex equivalent → archive priority chain becomes slices → storage-object (+ existing S3 object path unchanged).
4. Pipeline → **Convex Node action** (`"use node"`): 10-min hard cap vs measured 126.8s pipeline, 512 MiB — must stream unzip (`yauzl`), pass storage IDs only (5 MiB arg cap), and use `ctx.runMutation` for every event row; deterministic retries duplicated deliberately by existing sweep, actions are at-most-once (`scheduler` caveat noted).
5. Realtime (user-picked): reactive `useQuery` on `scan_events` replaces `EventSource` + the SSE route; 400-event pacing/capping logic (`use-paced-events.ts`) is kept where useful but fed from Convex subscriptions; the 1200ms pump becomes the latency *comparison benchmark*, not the transport.
6. Auth: `convex/auth.config.ts` trusts Clerk (domain + `applicationID: "convex"`); functions do `ctx.auth.getUserIdentity()` and mirror users by `tokenIdentifier`. Requires enabling the "Convex" JWT template in the Clerk dashboard (Gate A). The `ensureUser` mirror must also ingest `email/name` claims and derive `ownerId`→clerk `subject` — ownership columns stay `clerkId`.
7. Rate limits: Arcjet STAYS on the Next edge for public endpoints that survive (`/api/waitlist`, `/api/protection`, folder paste, billing). Inside Convex, per-account gates (daily allowance, token-bucket, per-account scan rate) become mutations using counters on `users`/`scans` docs — same order as today: Arcjet → sign-in → ensureUser → rate → allowance → token bucket (tests/chunked-upload pins the order as a contract).

## File Structure

- Create: `convex/schema.ts` — the 7 tables in Convex terms.
- Create: `convex/functions/{users,scans,scanchunks,findings,scanevents,waitlist,workspaces,billing}.ts` — queries + mutations (auth-scoped args).
- Create: `convex/functions/pipelineAction.ts` — `"use node"` extraction/scan pipeline + scheduler entrypoint.
- Create: `convex/auth.config.ts` — Clerk provider config; Create `convex/crons.ts`.
- Create: `convex/functions/{users,scans,scanchunks,findings,scanevents,waitlist,workspaces,billing}.ts` — queries + mutations (identity via `ctx.auth`).
- Create: `packages/db/src/convex/{client.ts,data-layer.ts}` — admin-path `ConvexHttpClient` for the surviving Next routes (billing/webhook, health, waitlist).
- Modify (Next-frontend, Convex-native): `LiveScanGraph.tsx`, `ReportView.tsx`, `ApplicationsList.tsx`, `DashboardUploader.tsx`, `FindingsExplorer.tsx`, `ManageBillingButton`/`UpgradeButton` go reactive (`useQuery`/`useMutation` via new `ConvexClientProvider.tsx` wrapping the app + `ConvexProviderWithClerk`).
- DELETE: `api/scans/[id]/events/route.ts` (SSE), `api/scans/chunked/route.ts` (init/chunk/finalize become mutations + direct storage POSTs), `api/scan-summary/[id]` (reactive report query), `api/scans` single-zip POST (direct storage upload; folder-paste zips ≤4.5 MB stay server-side in a slimmer `api/scans/paste`), and with them the `use-paced-events` SSE contract pins, `unstable_cache`/`revalidateTag` choreography (`cachedListScans`, `scanListTag`, `dropScanList`), and `maxDuration=300` logic.
- Modify: `middleware.ts` CSP `connect-src` — add `wss://*.convex.cloud` and `https://*.convex.site` (websocket + HTTP endpoints).
- Modify: `tests/*.test.ts` — 31 files: behavior pins stay identical in intent; route/SSE/cache/Prisma-text pins get re-expressed against mutations, schema, and reactive components.
- Create: `scripts/migrate-supabase-to-convex.mjs` — one-shot User/Scan/Waitlist export/import (reads via Prisma from DATABASE_URL, writes via ConvexHttpClient admin).

---

### Task 1: Convex scaffold + local anonymous backend

**Files:** Create `convex/schema.ts` (stub), `convex/functions/_health.ts`; Modify `package.json` (add `convex` dep).

- [ ] **Step 1: Install dep** — `npm i convex@^1.49.0` (root; verify `node >=22` satisfied on v24 local, node 22 on Vercel).
- [ ] **Step 2: Local anonymous dev backend** — `npx convex dev --configure --dev-deployment local` (beta anonymous local; confirm prompts are non-blocking or scripted via flags; NEVER attach to user's Convex cloud identity yet — that is a prod-adjacent op needing go).
- [ ] **Step 3: Verify ports don't collide with 3000** — after boot, `lsof -iTCP:3000` must show only the user's own Next server; document actual local backend port if any.
- [ ] **Step 4: Typecheck** — `npx tsc --noEmit` clean including `convex/**` and `_generated` outputs.
- [ ] **Step 5: Commit** (branch: create `convex-backend` off `main` first).

### Task 2: Schema port (7 tables)

**Files:** Create `convex/schema.ts`.

- [ ] **Step 1: Write schema** — full code:

```ts
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  users: defineTable({
    id: v.string(), // legacy cuid kept for URL continuity
    clerkId: v.string(), email: v.string(),
    firstName: v.optional(v.string()), lastName: v.optional(v.string()),
    name: v.optional(v.string()), imageUrl: v.optional(v.string()),
    role: v.string(), plan: v.string(), planStatus: v.string(),
    planRenewsAt: v.optional(v.number()), planEventAt: v.optional(v.number()),
    dodoCustomerId: v.optional(v.string()), dodoSubscriptionId: v.optional(v.string()),
    emailVerifiedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_clerk", ["clerkId"])
    .index("by_email", ["email"])
    .index("by_dodo_customer", ["dodoCustomerId"]),
  scans: defineTable({
    id: v.string(), ownerId: v.string(),
    status: v.string(), // uploading|queued|running|done|failed
    sourceName: v.string(), sourceKind: v.string(), // zip|folder|url
    archiveKey: v.optional(v.string()), // S3 path retained
    archiveStorageId: v.optional(v.id("_storage")),
    archiveBytes: v.optional(v.number()),
    riskScore: v.optional(v.number()), verdictSummary: v.optional(v.string()),
    stats: v.optional(v.record(v.string(), v.any())),
    error: v.optional(v.string()),
    startedAt: v.optional(v.number()), finishedAt: v.optional(v.number()),
    createdAt: v.number(), updatedAt: v.number(),
  })
    .index("by_owner_created", ["ownerId", "createdAt"])
    .index("by_status", ["status", "createdAt"])
    .index("by_owner_source", ["ownerId", "sourceName"]),
  scan_chunks: defineTable({
    id: v.string(), scanId: v.string(), seq: v.number(),
    storageId: v.id("_storage"), size: v.number(),
    createdAt: v.number(),
  }).index("by_scan_seq", ["scanId", "seq"]),
  findings: defineTable({
    id: v.string(), scanId: v.string(),
    severity: v.string(), title: v.string(),
    whatIsWrong: v.optional(v.string()), whyItMatters: v.optional(v.string()),
    howToFix: v.optional(v.string()),
    attackType: v.optional(v.string()), cwe: v.optional(v.string()),
    path: v.optional(v.string()), lines: v.optional(v.string()),
    source: v.string(), confidence: v.optional(v.number()),
    reasoning: v.optional(v.string()),
    models: v.array(v.string()).default([]),
    corroboration: v.optional(v.number()),
    disputed: v.boolean().default(false),
    disputeReason: v.optional(v.string()),
    dedupeKey: v.string(),
  })
    .index("by_scan_severity", ["scanId", "severity"])
    .index("by_scan_dedupe", ["scanId", "dedupeKey"]),
  scan_events: defineTable({
    id: v.string(), scanId: v.string(), ts: v.number(),
    agent: v.string(), level: v.string(), message: v.string(),
    meta: v.optional(v.record(v.string(), v.any())),
  }).index("by_scan_ts", ["scanId", "ts"]),
  waitlist_entries: defineTable({
    id: v.string(), email: v.string(), source: v.string(),
    createdAt: v.number(),
  }).index("by_email", ["email"]),
  workspaces: defineTable({
    id: v.string(), title: v.string(), userId: v.string(),
    message: v.optional(v.record(v.string(), v.any())),
    fileData: v.optional(v.record(v.string(), v.any())),
    createdAt: v.number(), updatedAt: v.number(),
  }).index("by_user", ["userId"]),
});
```

- [ ] **Step 2: Pin test** — `tests/convex-schema.test.ts`: read `schema.ts`, assert table names + index names (`by_scan_seq`, `by_scan_dedupe`, `by_scan_ts`) and that every `v.number()` timestamp field has explicit `Epoch`-semantics comment; run, see it pass.
- [ ] **Step 3: Run `npx convex codegen` + `tsc --noEmit`** — clean.
- [ ] **Step 4: Commit.**

### Task 3: Data-layer seam + client

**Files:** Create `packages/db/src/convex/client.ts`, `packages/db/src/convex/data-layer.ts`; Modify `packages/db/package.json` deps; Modify `packages/db/src/index.ts` (export `data()` factory honor `DATA_BACKEND`).

Interfaces (consumes env names `CONVEX_DEPLOY_KEY_TEAM`, `CONVEX_URL`; produces `data()` returning typed methods for each lib):

```ts
// client.ts (signature)
import { ConvexHttpClient } from "convex/browser";
export function convexAdminClient(): ConvexHttpClient // lazily created; throws early if CONVEX_DEPLOY_KEY_TEAM unset and DATA_BACKEND=convex
```

- [ ] **Step 1:** Add `packages/db/src/convex/client.ts` (singleton on globalThis for dev parity with prisma; throws with honest error naming missing env).
- [ ] **Step 2:** Add `data-layer.ts` declaring ALL method signatures the libs/routes use today (from audit §2–§6): `ensureUser`, `createScan`, `handleChunkInit/chunk/finalize`, `beginScan`, `emitEvent`, `flushEvents`, `readEventsAfter`, `replaceFindings`, `updateScanStatus`, `countCompletedScans`, `listScans(ownerId)`, `getScanWithOwner`, `deleteScan`, `deleteFindings`, `disputeFinding`, `upsertWaitlist`, `getBillingUser`, `setPlanFromWebhook`, plus `health()` probe. Exact arg/result types mirrored from existing Prisma call sites (`apps/web/src/lib/scans.ts`, `pipeline/index.ts`).
- [ ] **Step 3:** Prisma backend keeps working: `DATA_BACKEND=prisma` (default) skips Convex client entirely — verified by a test that prisma path loads without Convex envs.
- [ ] **Step 4: Commit.**

### Task 4: users + waitlist mutations (dedup patterns)

**Files:** Create `convex/functions/users.ts`, `convex/functions/waitlist.ts`.

```ts
// users.ts — ensureUser: the SAME serializable tx, no P2002 dance needed
export const ensureUser = mutation({
  args: { id: v.string(), clerkId: v.string(), email: v.string(),
          firstName: v.optional(v.string()), lastName: v.optional(v.string()),
          imageUrl: v.optional(v.string()) },
  async handler(ctx, a) {
    const byClerk = await ctx.db.query("users").withIndex("by_clerk", q => q.eq("clerkId", a.clerkId)).unique();
    if (byClerk) {
      await ctx.db.patch(byClerk._id, { name: [a.firstName, a.lastName].filter(Boolean).join(" ") || undefined, imageUrl: a.imageUrl });
      return byClerk.id;
    }
    const byEmail = await ctx.db.query("users").withIndex("by_email", q => q.eq("email", a.email)).first();
    if (byEmail) { // account recovery merge: adopt Clerk id
      await ctx.db.patch(byEmail._id, { clerkId: a.clerkId });
      return byEmail.id;
    }
    await ctx.db.insert("users", { ...a, role: "user", plan: "free", planStatus: "inactive", createdAt: Date.now() });
    return a.id;
  },
});
```

- [ ] **Step 1:** Implement `ensureUser` + `waitlist.upsert` (email unique CAS: query by_email → unique() → insert if absent → else no-op returning position computed by `count(createdAt lte entry.createdAt)`).
- [ ] **Step 2:** Unit-test in local backend via `npx convex run --dev users:ensureUser '<json>'` — two runs same clerkId → one row (assert via `by_email` count).
- [ ] **Step 3: Commit.**

### Task 5: scans mutations (create/list/status/sweep/delete + free-allowance gate)

**Files:** Create `convex/functions/scans.ts`.

Signatures (arg/return exact):
- `createScan({ ownerId, sourceName, sourceKind, archiveKey?, archiveStorageId?, status, archiveBytes? }) -> { id }` — mirrors legacy curl ids.
- `listScansForOwner({ ownerId, limit=100 }) -> rows: Scans[] (by_owner_created desc)`.
- `countCompleted({ ownerId, sinceTs }) -> number` (free-allowance gate; non-tx read kept identical to today's accepted race).
- `updateScanStatus({ id, status, error?, riskScore?, verdictSummary?, stats?, startedAt?, finishedAt? , now })` — one tx; also bumps `updatedAt: now`.
- `sweepSuperseded({ ownerId, sourceName, keeperId }) -> deleted ids` (by_owner_source + delete too-old terminal runs).
- `deleteScan({ ownerId, id }) -> { ok, reason? }` (refuse `running|queued`; per-doc delete children via `deleteChildren(scanId)` helper reading by indexes; delete _storage objects referenced by chunk/scan rows).

- [ ] **Step 1:** Implement all six + port `hasLiveUrlScans`, `getScanWithOwner`.
- [ ] **Step 2:** Run `npx convex run --dev` smoke: create → list → sweep → delete all pass; delete refuses running (assert reason "running").
- [ ] **Step 3: Commit.**

### Task 6: chunk ingest (storage-of-record, contiguity, idempotency)

**Files:** Create `convex/functions/scanchunks.ts`; Modify `apps/web/src/app/api/scans/chunked/route.ts` (route logic unchanged; `data()` call swap).

Flow per audit: `init` (owner+gate+sweep prior uploading), `chunk` (per-chunk: Next route gets short-lived `generateUploadUrl` → server POSTs 3.5 MiB as blob → mutation `(scanId, seq, storageId, size)` insert), `finalize` (single ordered read by `by_scan_seq`, contiguity by index `seq===i` since `_storage` metadata drives size; contiguity/state check done in ONE serializable mutation:
`finalizeChunks({ scanId })` reads metadata docs ordered, sizes from `db.system.get(storageId)`, magic bytes deferred to action (as today where pipeline re-checks), sets status `queued`, `archiveBytes` = Σ size; duplicate re-POST (same `(scanId, seq)` twice) resolves by `unique()` tx check → returns `{ duplicate: true }` (equivalent to old P2002 answer).

- [ ] **Step 1:** Implement chunk insert-mutation + finalize-mutation (all reads/writes in one tx; assert no per-chunk `scans` row update — retired counter stays retired).
- [ ] **Step 2:** Smoke via `npx convex run --dev` (multipart can't ride run — craft bytes via direct `fetch(generatedUploadUrl)` helper script).
- [ ] **Step 3: Commit.**

### Task 7: findings replace/delete/dispute

**Files:** Create `convex/functions/findings.ts`.

- `replaceFindings({ scanId, findings[] , gateTs })` — ONE tx: read all by_scan_dedupe; delete extras; insert missing (atomicity preserved, replaces final `$transaction`); update scan `done`.
- `deleteFindings({ ids })` / `deleteFinding({ ownerId, id })` (ownership transitive via scan owner read in same tx), `disputeFinding({ id, reason, ownerId })` (patch `disputed/reason`).
- [ ] **Step 1:** Implement. **Step 2:** smoke + unit tx schedule. **Step 3: Commit.**

### Task 8: events emit/read pipeline

**Files:** Create `convex/functions/scanevents.ts`; Modify SSE route to swap read source (pump/heartbeat/busy flags 100% unchanged).

- `emitEvent({ id, scanId, ts, agent, level, message, meta? }) -> ok` (by_scan_ts rather than ts-default(now); **`emit` is still one-at-a-time from pipeline action**).
- `readEventsAfter({ scanId, lastTs, limit }) -> rows (by_scan_ts gt lastTs, tz ordered by `_creationTime` tiebreak naturally)`.
- `flushEvents` semantics: pipeline action awaits all outstanding `ctx.runMutation` before status flip (drops the pool-starvation era, doubles up ordering safety).
- `writeMs` telemetry stays pure client-side timing (pipeline action measures `Date.now()` deltas around each `runMutation`) — contract unchanged.
- [ ] **Step 1:** Implement. **Step 2:** `tests/convex-events.test.ts` pins pump unaffected (source-pins on `setInterval(..., 1200)` REMAIN PASSING — route file only swaps read backend call). **Step 3: Commit.**

### Task 9: billing CAS in serializable tx (checkout first-writer-wins, webhook ordering)

**Files:** Create `convex/functions/billing.ts`.

- `claimCheckout({ clerkId, checkoutIdEmpKey, cashIdempotencyKey })` CAS: read `by_clerk.unique()`, if `dodoCustomerId === null` patch; else no-op.
- `applyWebhookPlan({ clerkId, eventAt, plan, planStatus, planRenewsAt, dodoCustomerId?, dodoSubscriptionId? , eventId })` CAS: read-by-clerk unique; if `planEventAt` null or `planEventAt < eventAt` patch else return "stale".

- [ ] **Step 1:** Implement. **Step 2:** `tests/convex-billing.test.ts` mirrors `billing-idempotency.test.ts` CAS expectations (ordering, stale-answer). **Step 3: Commit.**

### Task 10: pipeline node action (unzip→scanners→analyst→finalize)

**Files:** Create `convex/functions/pipelineAction.ts` (`"use node"`); Modify `apps/web/src/lib/pipeline/planner.ts`(wrapper to schedule action via fetchMutation); Validate dependency `yauzl` bundle ≤230MB code cap is fine (it is).

Impl strategy (docs-locked):
1. Action begins: load scan row by `id` via `ctx.runQuery`; if status != queued → `aborted`.
2. Get storage.InteropServices from chunk metadata docs; get `_storage` `getUrl` of full archive/each chunk; stream to `node:os.tmpdir()` joined slices; on no archive → URL skip.
3. Stream-unzip with yauzl (never `unzipSync` — 512 MiB memory cap), iterate entries, run `packages/scanners` core heuristics streaming per file (size-gated like today's MAX_BYTES per scan). `AI_BASE_URL`/`AI_API_KEY` are runtime context (envs set via `npx convex env set AI_BASE_URL` / `AI_API_KEY` on the dev deployment when live-testing).
4. Per-file + step events via `ctx.runMutation` of `scanevents:emitEvent`, **await each (chained)** with `writeTimings` captured exactly as today.
5. Findings: `runMutation findings:replaceFindings` (full Tx).
6. Setter: `runMutation scans:updateScanStatus` → done/failed.
7. S3: existing downstream `archive-store` untouched.

Fail-safe: foreman ID instead of `ctx.deferred `? If `ctx.scheduler.after(1s, "pipelineAction:start", {scanId})` — **`scheduler` warn**: scheduled actions at-most-once; so the `enqueueScan` mutation does `ctx.scheduler.after(0, internal.functions.pipelineAction.start, { id })` and any retry is user-driven (existing retry surface already handles via status re-create).

- [ ] **Step 1:** Implement. **Step 2:** Local smoke on dev deployment with a demo zip: status lifecycle events + writeMs show similar shape; typecheck. **Step 3: Commit.**

### Task 11: Frontend rewire to reactive Convex + route retirement + tests rewrite

**Files:** Create `apps/web/src/components/ConvexClientProvider.tsx` (`ConvexProviderWithClerk` + `sessionId`→Clerk token glue); Modify `LiveScanGraph.tsx`, `ReportView.tsx`, `ApplicationsList.tsx`, `DashboardUploader.tsx`, `FindingsExplorer.tsx` to `useQuery`/`useMutation`; DELETE SSE/chunked/scan-summary/scans-POST routes + `cachedListScans` cache choreography + `use-paced-events` SSE push path (keep pacing for batch catch-up); Modify `middleware.ts` CSP (`wss://*.convex.cloud`, `https://*.convex.site`).

- [ ] **Step 1:** Provider + auth glue; env `NEXT_PUBLIC_CONVEX_URL` (carrier commit + Vercel env at cutover).
- [ ] **Step 2:** Rewire graph/report to `useQuery(api.scanevents.pageAfter …)` reactive; report settle handshake (`flush→close→settle→refresh` pin) becomes "query transitions status done → router.push(report)" exactly-once (preserve `handled.current` semantics in new test).
- [ ] **Step 3:** Uploader: single zip = client `getUploadUrl` → POST blob → `scans:initSingle` mutation (magic bytes + preflight re-validated in pipeline action; document the UX delta); chunked worker keeps 3-parallel × 3.5 MiB but targets storage URLs; `init`/`finalize` mutations enforce the exact pinned gate order + MAX_SEQ + gap checks.
- [ ] **Step 4:** Dashboard list → `useQuery(api.scans.listByOwner)`; delete date-revival needs (ms→Date at render helper `scan-date.ts`); remove cache-tag tests or rewrite as "no cache layer" pins.
- [ ] **Step 5:** Tests: rewrite the 31 per audit §9 map — `db-schema` pins `convex/schema.ts` (+ Clerk mirror in `users.ts`), `chunked-upload` pins the mutation CAS path, `live-graph` pins reactive settle flow, `stage0-caching` collapses into provider/URL-grammar pins, `archive-store` keeps S3 pins + storage-object key shape, delete/SSE-route-file pins flip to "route file absent + mutation exists" guards. Full `vitest run` green.
- [ ] **Step 6:** `npx next build` + `tsc --noEmit`; Commit (big; review via diff).

### Task 12: Benchmark parity locally (dev deployment)

- [ ] Upload a demo zip; measure e2e aiming ≤ 190s (172.3 + 10%); SSE tick doesn't regress; writeMs not NaN.
- [ ] Snapshot timings into `tests/fixtures/parity-baselines.json`.
- [ ] Commit.

### Task 13: Supabase data export → Convex import (script + one-shot run)

**Files:** Create `scripts/migrate-supabase-to-convex.mjs`.

Flow: Prisma read all tables from `DATABASE_URL` (Mumbai), map rows 1:1 (ts→epoch ms, bytes→storage via storage upload URL, models[] same), insert via ConvexHttpClient admin. Verify: counts equal per table op; spot-read rows.
- [ ] **Step 1:** script + trial against a dev/prod snapshot export (never against prod SUPA directly first; test with a small seeded table).
- [ ] **Step 2:** Run on a **list of tables** with go: user go required (touching Mumbai creds = read access though; rule: read creds never leave script run).

### Task 14: Prod cutover (STAGED, each gate user-verified)

- [ ] Gate A: user enables the **"Convex" JWT template** in Clerk dashboard + creates/logs into Convex project (`npx convex login` interactive) — both account-owner actions.
- [ ] Gate B: deploy Convex (`npx convex deploy` with `CONVEX_DEPLOY_KEY` in Vercel env, never printed) + `npx convex env set` for `CLERK_JWT_ISSUER_DOMAIN`/`AI_BASE_URL`/`AI_API_KEY`/etc on the prod deployment.
- [ ] Gate C: carrier commit for envs (`NEXT_PUBLIC_CONVEX_URL` etc if used) + Vercel env vars via dashboard; auto-deploy; canary scan.
- [ ] Gate D: prod parity bench vs baseline (same fixture); AI panel response; SSE graph pump; dashboard list.
- [ ] Gate E: status update — **Supabase stops being written (feature flag flips default backend)**; Mumbai project then user deletes/pauses by their explicit pick.

---

## Rollback Plan (must remain valid at every task boundary)

Task 1–11 keep `DATA_BACKEND=prisma` default: no behavior change, deployable at any time.
Task 12–13 are additive tooling; cutover is only at Task 14, gated, and reverts by flipping `DATA_BACKEND=prisma` (or redeploying the last pre-cutover Vercel commit). Supabase project itself is NEVER touched programmatically.

## Explicit Non-Goals (this plan)

- Migrating to reactive-first FE (separate later plan).
- Removing Clerk, Arcjet, S3-of-archive-store: unchanged.
- Deleting Supabase project: user decision; system only ends writes.

## Risk register carried from audit (build-time tripwires)

1. Node action cannot pull a >5 MiB arg — only storage IDs cross the boundary (VERIFIED pattern from docs).
2. 512 MiB memory budget: no `unzipSync`, stream with yauzl + bounded per-file buffers.
3. Event fanout: action `runMutation` per row, measured with writeMs — alert if mean > 50ms persistently (would indicate a Convex throughput regression vs Postgres).
4. Serializability gets rid of P2002 but adds OCC retry latency for churn-heavy writes (chunk init sweeps, webhook events) — measure twice.
5. `_creationTime` ordering is insertion-order — do NOT rely on it as a global duplicate-prevention clock (keep `ts` explicit as today).
6. No app rate-limiting on HTTP endpoints — never expose scan triggers as HTTP actions in phase 1.
7. Scheduled actions are at-most-once → status re-create sweep (already in product) is the recovery path.
8. Direct storage upload URLs are one-time bearer grants: a leaked URL uploads one blob. Mitigate: chunk-POST URLs minted per-attempt, orphan cleanup sweep deletes `_storage` objects no metadata row claimed within 24h.
9. CSP breakage risk: Convex websockets must be whitelisted or ALL reactive queries fail silently in prod — first cutover smoke must assert a live subscription (not just HTTP 200).
10. `preloadQuery` (App-Router SSR) is beta: prefer client-side `useQuery` hydration for dashboard v1 to avoid snapshot inconsistency.
