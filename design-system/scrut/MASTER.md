# Scrut — Design System (MASTER)

Source of truth for the Scrut UI. Read this before building or restyling a page.
Validated against `apps/web/src/app/globals.css` on 2026-11-22.

## Direction

**Data-dense instrument console** on a pinned paper palette. The product's job is
to turn a security scan into a report a non-expert can act on, so the interface
behaves like an instrument: everything is measurable, labelled, and comparable.
Density is the point — this is not a marketing site with a dashboard bolted on.

Style dials used: `density 8/10` (dense/dashboard), `motion 5/10` (standard).

### Why the palette is not the design-system default

The `ui-ux-pro-max` search recommends a blue `#1E40AF` / amber `#D97706` palette on
`#F8FAFC`. **That recommendation was deliberately not applied.** The brand palette
was pinned explicitly by the project owner. A pinned brief outranks a generated
default. The *structural* advice from the search — KPI cards, chart grid, data
tables, minimal padding, filtering — was adopted in full.

## Colour tokens (Tailwind v4 `@theme`, in `apps/web/src/app/globals.css`)

One light theme. Role names are stable, so component classes (`text-fog`,
`bg-panel`, `border-line`) re-skin through the tokens rather than a rewrite.

| Token | Hex | Use |
|---|---|---|
| `--color-ink` | `#FFFFFF` | Page ground |
| `--color-panel` | `#FFFFFF` | Card / panel surface |
| `--color-panel-2` | `#FAFAFA` | Recessed rows, stages |
| `--color-raise` | `#FFFFFF` | Highest raised surface |
| `--color-line` | `#E4E4E7` | Hairline borders, table rules |
| `--color-grid` | `#F1F1F3` | Chart gridlines (quieter than data) |
| `--color-axis` | `#71717A` | Axis ticks and axis labels |
| `--color-fog` | `#18181B` | Primary text |
| `--color-mist` | `#71717A` | Secondary text, labels, metadata |
| `--color-accent` | `#2F6BFF` | Brand blue; links, focus, primary actions |
| `--color-accent-light` | `#1F55E0` | Data stroke |

Severity ramp — severe = red, middle neutral, safe = green; values mirror
`chart-theme.ts` exactly (one ramp for CSS and charts):

| Token | Hex |
|---|---|
| `--color-crit` | `#C81E1E` |
| `--color-high` | `#C2410C` |
| `--color-med` | `#A16207` |
| `--color-low` | `#15803D` |
| `--color-ok` | `#15803D` |

The landing's orange (`--lf-orange: #FE6E00`) belongs to the marketing scope only.
Do not import it into app surfaces; the scan instrument's accent is the blue above.

Chart colours live as literals in `apps/web/src/components/chart-theme.ts`
because recharts cannot read CSS variables. That file is the single place to
change a series colour; it mirrors the tokens above.

## Typography

| Role | Face | Notes |
|---|---|---|
| Display + body | Instrument Sans | Headings, prose, buttons, wordmarks |
| Data | JetBrains Mono | All numbers, unit labels, kickers, code, file paths |

Rules: `.num` for large readouts, `.num-mono` for inline figures, `.kicker` for the
small uppercase label above a value. Every number is `tabular-nums` so digits don't
shift between renders.

## Structure

- `.panel` + `.panel-head` / `.panel-label` / `.panel-meta` — the **one** card
  surface. Every chart, table, and content block uses it. This is what makes a
  dense grid read as a single instrument rather than unrelated boxes.
- `.tbl` — dense table: hairline row rules, mono uppercase headers, `.col-num` for
  right-aligned numeric columns.
- `.rail` — sticky report summary column (gauge, severity legend, facts, section
  index). **The signature element.** One per report page, never duplicated.
- `.cov-row` — labelled horizontal bars. Used instead of a second pie chart so
  magnitudes compare directly.
- `.filt` — filter chips with `aria-pressed`.

## Scan orb (Metalforge `thinking-orbs`, style `converge`)

The live scan's "thinking" mark in the progress card. It is the one place the app
carries a moving object, so it stays small and quiet.

- Component: `apps/web/src/components/ScanOrb.tsx`, mounted by `ScanRail`.
- Geometry: 150 discs, Fibonacci sphere sliding down its meridians into one
  equatorial ring and back over a 4.8 s loop. Drawn as 2D canvas discs, not a
  full-screen shader.
- Tokens (scoped on `.scan-orb` in `globals.css`):

| Token | Hex | Use |
|---|---|---|
| `--orb-dot` | `#5B8CFF` | Discs (progress gradient's light stop) |
| `--orb-pill` | `#17181C` | Pill ground |
| `--orb-label` | `#E8EBF2` | Status word |

- The dot colour is read from CSS at mount. Never hard-code a second hex in the
  component; changing the token must re-colour the canvas.
- Motion: capped at 30 fps, paused while the tab is hidden, one static frame
  under `prefers-reduced-motion`. The orb is `aria-hidden`; the adjacent
  `role="progressbar"` carries the real value.

## Non-negotiable rules

1. **No emoji as icons.** Use `apps/web/src/components/Icon.tsx` (inline SVG,
   inherits `currentColor`). Emoji render differently per OS and can't be styled.
2. **Charts always carry labels.** A donut gets a companion legend listing name and
   count; a bar carries its own value label. Never rely on colour alone.
3. **Progressive disclosure for prose.** Findings are one scannable row; the
   plain-English what/why/fix appears only when the row is opened.
4. **Tabular numerals everywhere** a number appears.
5. Labels always visible — no placeholder-only form fields, no icon-only controls
   without `aria-label`.
6. Respect `prefers-reduced-motion` (handled globally in `globals.css`); chart
   animations are disabled via `isAnimationActive={false}`, and the scan orb
   renders a still frame.
7. Contrast ≥ 4.5:1. `--color-mist` on `--color-panel` is the lightest pairing
   allowed for body text.

## Known gaps

- Only the scan page has been visually verified at 390×844 and 1440×900; the
  ≥1024px three-column dashboard grids are correct in markup but unverified in a
  real desktop viewport.
- Light mode only — the palette is ink-on-paper by design (`color-scheme: light`).
