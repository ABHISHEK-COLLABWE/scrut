# RepoRadar — Design System (MASTER)

Source of truth for the RepoRadar UI. Read this before building or restyling a page.

## Direction

**Data-dense dashboard** on a pinned paper palette. The product's job is to turn a
security scan into a report a non-expert can act on, so the interface behaves like
an instrument console: everything is measurable, labelled, and comparable. Density
is the point — this is not a marketing site with a dashboard bolted on.

Style dials used: `density 8/10` (dense/dashboard), `motion 5/10` (standard).

### Why the palette is not the design-system default

The `ui-ux-pro-max` search recommends a blue `#1E40AF` / amber `#D97706` palette on
`#F8FAFC`. **That recommendation was deliberately not applied.** The brand palette
was pinned explicitly by the project owner (cream surfaces, dark blue-teal ink).
A pinned brief outranks a generated default. The *structural* advice from the
search — KPI cards, chart grid, data tables, minimal padding, filtering — was
adopted in full.

## Colour tokens (Tailwind v4 `@theme`, in `apps/web/src/app/globals.css`)

*Updated for the current build: the early cream/blue-teal palette was replaced
by green-on-black; roles are unchanged, so this table is the live source.*

| Token | Hex | Use |
|---|---|---|
| `--color-ink` | `#0A0A0A` | Page background |
| `--color-panel` | `#121212` | Card / panel surface (glass, 0.74 alpha) |
| `--color-panel-2` | `#181818` | Raised rows, stages |
| `--color-raise` | `#1C1C1C` | Highest raised surface |
| `--color-line` | `#262626` | Hairline borders, table rules |
| `--color-grid` | `#101A14` | Chart gridlines (reads quieter than data) |
| `--color-axis` | `#5F7A6C` | Axis ticks and axis labels |
| `--color-fog` | `#F2F2F2` | Primary text |
| `--color-mist` | `#9A9A9A` | Secondary text, labels, metadata |
| `--color-accent` | `#42FF9E` | Brand green; primary button fill in-app |
| `--color-accent-light` | `#2BE382` | Data stroke |

Severity ramp — severe = red (bright → deep), middle neutral, safe = green;
values mirror `chart-theme.ts` exactly (one ramp for CSS and charts):

| Token | Hex |
|---|---|
| `--color-crit` | `#FF6B6B` |
| `--color-high` | `#E05555` |
| `--color-med` | `#9A9A9A` |
| `--color-low` | `#3FD68F` |
| `--color-ok` | `#3FD68F` |

Chart colours live as literals in `apps/web/src/components/chart-theme.ts`
because recharts cannot read CSS variables. That file is the single place to
change a series colour; it mirrors the tokens above.

## Typography

| Role | Face | Notes |
|---|---|---|
| Display | Space Grotesk | Headings, large numerals, buttons |
| Body | Inter | Prose, table content, labels |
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
   animations are disabled via `isAnimationActive={false}`.
7. Contrast ≥ 4.5:1. `--color-mist` on `--color-panel` is the lightest pairing
   allowed for body text.

## Known gaps

- Only mobile (645px) and the CSS breakpoints have been visually verified; the
  ≥1024px three-column grids are correct in markup but unverified in a real
  desktop viewport.
- Dark mode only — the palette is green-on-black by design (colour-scheme: dark).
