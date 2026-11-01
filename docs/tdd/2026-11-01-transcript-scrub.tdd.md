# TDD report — transcript-leak scrub + schema retirement

- Date: 2026-11-01
- Branch: `chore/drop-findings-trend`
- RED commit: `45708f2` — `test: add reproducer for transcript leak + retired workspaces table`
- GREEN commit: `9bf609d` — `fix: scrub failure lines out of the user transcript; retire the workspaces table`

## Why this work exists

The production audit (2026-11-01) flagged two code risks on user surfaces:

1. **Raw failure text reached users.** The pipeline catch persisted raw
   `err.message` into `scan.error` and broadcast `Scan failed: ${message}` into
   the live transcript; scanner warnings interpolated `String(err)` into the
   warnings list; an extraction failure embedded the absolute scratch path in
   its thrown message. All of that text is readable by the scan's owner and the
   analyst panel — server paths, signed storage URLs and stack fragments had a
   path to user-facing surfaces.
2. **Dead table.** The `workspaces` Convex table had zero consumers (no reader,
   no writer, no route) and was pinned only by a schema test.

## User journeys covered

1. *As a scan owner*, when my scan fails, I read a plain-language line I can act
   on — never infrastructure internals. Authored failures pass their message
   verbatim; everything unknown degrades to one canned line.
2. *As an operator*, I still get the full raw diagnosis — in `console.*`, the
   surface only the deployment sees.
3. *As a maintainer*, the schema carries only tables the product reads or
   writes; nothing ships because a test once pinned it.

## Guarantees (what each test locks)

| Guarantee | Pinned by |
|---|---|
| `UserSafeError` is an `Error` subclass; authored messages pass through `userSafeFailureLine` verbatim | `tests/transcript-scrub.test.ts` — `userSafeFailureLine` |
| Unknown internal errors (including raw strings, `undefined`, plain objects thrown across a dependency) degrade to `GENERIC_FAILURE_LINE` containing none of the raw text | same describe, cases 2–3 |
| `scan.error` persists `safe.slice(0, 500)` — raw `message.slice(0, 500)` must not reappear | source pin: `pipeline/index.ts` |
| Broadcast is `Scan failed: ${safe}` — raw interpolation banned | source pin |
| Raw detail goes to the operator console (`console.error(\`[scan ${scanId}] failed:\`)`) | source pin |
| All 9 pipeline throw sites throw `UserSafeError`; zero `throw new Error(` remain | source pin (counted) |
| Presence-audit and live-DAST warn paths use authored lines, not `String(err).slice(0, 120)` | source pin |
| Scanner warnings never interpolate `err` text; failures logged via `console.error` | source pin: `packages/scanners/src/index.ts` |
| All 6 `url-target.ts` throw sites throw `UserSafeError`; zero bare throws | source pin (counted) |
| `assertDirExists` throws a safe line without the path; the path stays in `console.warn` (operator surface) | source pin (both halves) |
| `workspaces: defineTable(` absent from `convex/schema.ts` | `tests/db-schema.test.ts` — retired tables |
| `.index("by_user", ["userId"])` absent (ownership lives on scans/users only) | same describe |

## RED evidence (`45708f2`)

`npx vitest run tests/transcript-scrub.test.ts tests/db-schema.test.ts`:

- `transcript-scrub.test.ts` → **failed for the intended reason**: module-missing
  on `../apps/web/src/lib/failure.js` (the boundary contract did not exist), and
  every source pin below it failed against the then-current raw-message code.
- `db-schema.test.ts` → **2 failed, 11 passed**: both failures were the intended
  RED (workspaces table and its `by_user` index still present). The 11 passing
  schema contract tests stayed green throughout — no collateral.

No pre-existing test pinned any leak string (checked before writing the RED), so
nothing needed to be granted an exemption from the new contract.

## GREEN execution summary (`9bf609d`)

Minimal implementation, no behavior change beyond the failure surfaces:

- `apps/web/src/lib/failure.ts` (new): `UserSafeError`, `GENERIC_FAILURE_LINE`
  (`"The run failed unexpectedly — start the scan again."`),
  `userSafeFailureLine(err)`.
- `pipeline/index.ts`: 9 throws → `UserSafeError`; catch block computes
  `safe = userSafeFailureLine(err)`, emits/persists only `safe`, keeps `detail`
  (raw message) in `console.error`; presence + DAST warn paths scrubbed to
  authored lines with raw `err` moved to `console.warn`.
- `url-target.ts`: 6 throws → `UserSafeError` (all operator-written messages
  about the user's own request — safe by construction).
- `extract.ts`: `assertDirExists` logs the missing path via `console.warn` and
  throws the authored safe line without the path.
- `packages/scanners/src/index.ts`: both warning catches now push
  "`${name}: failed this run and was skipped`" to the transcript and the full
  error to `console.error`.
- `convex/schema.ts`: `workspaces` table + `by_user` index removed; header note
  records the retirement. `npx convex codegen` ran clean (exit 0) and produced
  **no diff** in `convex/_generated` — zero `workspaces` references remain in
  the regenerated bindings.

Gate after each fix step:

1. Target run after implementation: 25/26 — the single failure was the test
   being too blunt (asserting the literal path-bearing string absent
   *file-wide*, while it correctly still exists inside the allowed
   `console.warn`). The assertion was tightened to pin both halves of the
   contract: no `throw new Error(` in `extract.ts`, the safe line present, and
   the path confined to the `console.warn` operator line. Re-run: 26/26.
2. Full suite: `npx vitest run` → **354 passed / 3 skipped** (31 files passed /
   1 skipped). Baseline before this work was 341 + 3; the +13 delta is exactly
   the 13 new transcript-scrub tests (db-schema net unchanged: 2 pins rewritten
   as 2 retirement pins).
3. `npx tsc --noEmit -p apps/web` → exit 0.

## Coverage — honest note

This repo has no coverage tooling (no `coverage` script), so no line-coverage
percentage is claimed. The verification posture instead:

- **Behavioral pins**: the `userSafeFailureLine` describe runs the real function
  through 4 cases (authored pass-through, unknown-degrades, non-Error values,
  subclass semantics).
- **Contract pins**: 9 source-regex assertions lock the text and shapes of the
  five production files, so the scrub cannot silently regress file-by-file.
- **Compiler gate**: `tsc --noEmit` over the app plus full-suite green, run
  after every commit in this cycle.
- The known gap: source pins verify the *code that ships*, not the runtime path
  end-to-end; a future integration test could fail a pipeline deliberately and
  inspect the persisted `scan.error`. Recorded here as debt, not hidden.

## Not part of this fix (unchanged on purpose)

- The advanced URL-target SSRF hardening (per-hop DNS resolution) shipped
  earlier in `509368d`; only its authored throw messages were marked safe here.
- Binding-level deep-health reaper was deleted by design in `34c6f47`; the Convex
  cron `_health.reap` is the single reaper.
- All commits are local on `chore/drop-findings-trend`, unpushed, pending the
  operator's go.
