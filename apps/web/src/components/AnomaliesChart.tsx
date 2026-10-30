"use client";

import { useMemo, useState } from "react";

/* The "Findings trend" card the dashboard mock carries, wired to real data:
   one flowing wave per finished scan — the deep green stream is total
   findings, the lighter line inside it is the critical-and-high share — with
   range tabs that genuinely filter the window. No fake points: the wave only
   bends where scans happened, each real point is marked with a dot whose
   styled tooltip names the run, and a window with fewer than two scans says
   so instead of drawing a decorative flat line — one point cannot curve. The
   breathing glow beneath it is design only: redrawn from the same real
   paths, so no second dataset is implied. The value gridlines are labeled
   with the finding counts their heights represent, under the same mapping
   the dots use. */

export interface AnomalyPoint {
  id: string;
  name: string;
  /** Finished-at (or created-at) as epoch milliseconds. */
  at: number;
  total: number;
  severe: number;
}

type Range = "3m" | "30d" | "7d";

const RANGES: Array<{ key: Range; label: string; ms: number }> = [
  { key: "3m", label: "Last 3 months", ms: 90 * 86_400_000 },
  { key: "30d", label: "Last 30 days", ms: 30 * 86_400_000 },
  { key: "7d", label: "Last 7 days", ms: 7 * 86_400_000 },
];

const W = 1000;
const H = 220;
const PAD = { left: 24, right: 24, top: 20, bottom: 34 };
/** Vertical breathing room: a value maps onto 92% of the plot height, so the
    wave never kisses the card's top edge. The value-axis gridline labels
    reuse the same constant — a labeled line is exactly the height a dot of
    that value reaches. */
const Y_SPREAD = 0.92;

const GREEN_LINE = "#4F8A28";
const GREEN_SOFT_LINE = "#A9C98B";
const GRID = "#F1F1EF";
const BASELINE = "#E7E7E3";
const AXIS_TEXT = "#8A8A83";

/** Day label. Pinned to UTC on purpose: a server timezone that differs from
    the visitor's would format different text from identical data — the same
    hydration-mismatch class the deterministic window guards against. */
const fmtDay = (ms: number) =>
  new Date(ms).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });

/** Catmull-Rom → cubic Bézier: the flowing constant-width wave the mock
    shows, with the curve's vertical overshoot clamped to the plot so a
    sparse point set can never dip under the baseline. */
function wavePath(pts: Array<{ x: number; y: number }>): string {
  const baseline = H - PAD.bottom;
  const clampY = (y: number) => Math.min(Math.max(y, PAD.top), baseline);
  if (pts.length === 0) return "";
  if (pts.length === 1) {
    const p = pts[0]!;
    return `M ${PAD.left} ${p.y} L ${W - PAD.right} ${p.y}`;
  }
  let d = `M ${pts[0]!.x} ${pts[0]!.y}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p1 = pts[i]!;
    const p2 = pts[i + 1]!;
    const p0 = pts[i - 1] ?? p1;
    const p3 = pts[i + 2] ?? p2;
    const c1x = p1.x + (p2.x - p0.x) / 6;
    const c1y = clampY(p1.y + (p2.y - p0.y) / 6);
    const c2x = p2.x - (p3.x - p1.x) / 6;
    const c2y = clampY(p2.y - (p3.y - p1.y) / 6);
    d += ` C ${c1x} ${c1y}, ${c2x} ${c2y}, ${p2.x} ${p2.y}`;
  }
  return d;
}

export default function AnomaliesChart({
  series,
  nowMs,
}: {
  series: AnomalyPoint[];
  /** The server render's "now". The window cutoff must never call Date.now()
      here — server render and hydration would compute it seconds apart, and a
      data point straddling the boundary regenerates the whole tree. */
  nowMs: number;
}) {
  const [range, setRange] = useState<Range>("3m");
  /** The finished scan whose dot is hovered or keyboard-focused — the styled
      tooltip follows it. Render-only state: server and client both start at
      null, so hydration has nothing to disagree about. */
  const [hover, setHover] = useState<number | null>(null);
  const meta = RANGES.find((r) => r.key === range) ?? RANGES[0]!;

  const view = useMemo(() => {
    const cutoff = nowMs - meta.ms;
    const pts = series
      .filter((s) => s.at >= cutoff)
      .slice()
      .sort((a, b) => a.at - b.at);
    if (pts.length === 0) return null;

    const baseline = H - PAD.bottom;
    const plotH = baseline - PAD.top;
    const firstAt = pts[0]!.at;
    const lastAt = pts[pts.length - 1]!.at;
    const span = Math.max(1, lastAt - firstAt);
    const atX = (ms: number) =>
      span === 1 ? W / 2 : PAD.left + ((ms - firstAt) / span) * (W - PAD.left - PAD.right);

    const yMax = Math.max(3, ...pts.map((p) => p.total));
    const atY = (v: number) => baseline - (v / yMax) * plotH * Y_SPREAD;

    const totalPts = pts.map((p) => ({ x: atX(p.at), y: atY(p.total) }));
    const severePts = pts.map((p) => ({ x: atX(p.at), y: atY(p.severe) }));
    const totalLine = wavePath(totalPts);
    const severeLine = wavePath(severePts);
    const line = totalLine || `M ${PAD.left} ${atY(0)} L ${W - PAD.right} ${atY(0)}`;
    const area = `${line} L ${totalPts[totalPts.length - 1]!.x} ${baseline} L ${totalPts[0]!.x} ${baseline} Z`;

    const tickCount = Math.min(6, Math.max(2, pts.length));
    const ticks = Array.from({ length: tickCount }, (_, i) => {
      const at = firstAt + (span === 1 ? 0 : (lastAt - firstAt) * (i / (tickCount - 1)));
      return { at, x: atX(at) };
    });

    // Value-axis labels: the finding count each gridline height represents,
    // read off the same atY mapping the dots use — so a labeled line is
    // exactly the height a dot of that value lands on. k=3 is the plot's
    // floor: its 0 labels the baseline.
    const gridTips = [1, 2, 3].map((k) => ({
      k,
      y: PAD.top + (plotH * k) / 3,
      v: Math.round(((1 - k / 3) / Y_SPREAD) * yMax),
    }));

    return { pts, totalPts, severePts, area, severeLine, ticks, yMax, gridTips };
  }, [series, meta.ms, nowMs]);

  return (
    <section className="mb-4 rounded-xl border border-[#E7E7E3] bg-white p-5 shadow-[0_1px_2px_rgba(20,20,15,0.04)]">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div>
          <p className="text-[14px] font-semibold tracking-[-0.01em] text-[#18181B]">Findings trend</p>
          {/* Legend: the two real series, named — the card never asks a
              visitor to hover blindly to learn what a line counts. */}
          <div className="mt-1.5 flex items-center gap-4">
            <span className="flex items-center gap-1.5 text-[11px] text-[#8A8A83]">
              <span
                aria-hidden="true"
                className="inline-block h-[2.5px] w-4 rounded-full"
                style={{ backgroundColor: GREEN_LINE }}
              />
              Total findings
            </span>
            <span className="flex items-center gap-1.5 text-[11px] text-[#8A8A83]">
              <span
                aria-hidden="true"
                className="inline-block h-[2.5px] w-4 rounded-full"
                style={{ backgroundColor: GREEN_SOFT_LINE }}
              />
              Critical / high
            </span>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Time range">
          {RANGES.map((r) => (
            <button
              key={r.key}
              type="button"
              role="tab"
              aria-selected={r.key === range}
              onClick={() => setRange(r.key)}
              className={
                "rounded-full border px-3 py-1 text-[12px] font-medium transition-colors " +
                (r.key === range
                  ? "border-[#DCDCD6] bg-[#F1F1EF] text-[#18181B]"
                  : "border-[#E7E7E3] text-[#4B4B47] hover:bg-[#FAFAF8]")
              }
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      {view && view.pts.length >= 2 ? (
        /* Absolute positioning context for the styled tooltip: the wrapper's
           box equals the svg's box (w-full block), so dot percentages place it. */
        <div className="relative mt-3">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="h-auto w-full"
            role="img"
            aria-label="Findings per finished scan over time"
          >
            <defs>
              <linearGradient id="anomaly-fill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#7FB069" stopOpacity="0.5" />
                <stop offset="100%" stopColor="#EDF6E3" stopOpacity="0.12" />
              </linearGradient>
              <filter id="anomaly-glow" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="6" />
              </filter>
            </defs>

            {/* Value-axis rectangles: the gridlines, each labeled with the
                finding count its height holds — under the same atY mapping
                the dots use, so a dot of value v reaches exactly the line
                labeled with v. The floor's 0 rides the baseline label. */}
            {view.gridTips.map((g) => (
              <g key={g.k}>
                <line x1={PAD.left} x2={W - PAD.right} y1={g.y} y2={g.y} stroke={GRID} strokeWidth="1" />
                <text x={W - PAD.right + 4} y={g.y + 3.5} textAnchor="start" fontSize="10" fill={AXIS_TEXT}>
                  {g.v}
                </text>
              </g>
            ))}
            <line x1={PAD.left} x2={W - PAD.right} y1={H - PAD.bottom} y2={H - PAD.bottom} stroke={BASELINE} strokeWidth="1" />

            {/* Decorative surf: the same real area re-lit as a blurred glow, and
                the real line echoed wide and soft beneath the crisp one. Both
                breathe slowly; the echo sits in its own <g> because a CSS
                transform animating on the path would override the SVG
                transform attribute that positions the layer. */}
            <path
              d={view.area}
              fill="#7FB069"
              opacity="0.16"
              filter="url(#anomaly-glow)"
              className="svg-wave-soft"
            />
            <g transform="translate(0 5)">
              <path
                d={wavePath(view.totalPts)}
                fill="none"
                stroke="#7FB069"
                strokeWidth="8"
                strokeLinecap="round"
                filter="url(#anomaly-glow)"
                className="svg-wave-soft svg-wave-late"
              />
            </g>

            <path d={view.area} fill="url(#anomaly-fill)" />
            <path
              d={view.severeLine}
              fill="none"
              stroke={GREEN_SOFT_LINE}
              strokeWidth="2"
              strokeLinecap="round"
            />
            <path
              d={wavePath(view.totalPts)}
              fill="none"
              stroke={GREEN_LINE}
              strokeWidth="2.5"
              strokeLinecap="round"
            />

            {/* The dots carry the interaction: hover or keyboard-focus pops the
                styled tooltip above them (focusable circles keep the run's
                numbers reachable without a pointer). The native <title> is
                gone — a browser tooltip and a styled one would both fire. */}
            {view.totalPts.map((p, i) => (
              <circle
                key={view.pts[i]!.id}
                cx={p.x}
                cy={p.y}
                r={hover === i ? 5 : 3.5}
                fill="#FFFFFF"
                stroke={GREEN_LINE}
                strokeWidth="1.5"
                className="cursor-pointer focus:outline-none"
                tabIndex={0}
                role="img"
                aria-label={`${view.pts[i]!.name} — ${view.pts[i]!.total} findings (${view.pts[i]!.severe} critical/high), ${fmtDay(view.pts[i]!.at)}`}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
              />
            ))}

            {view.ticks.map((t, i) => (
              <text
                key={`${t.at}-${i}`}
                x={t.x}
                y={H - 10}
                textAnchor="middle"
                fontSize="12"
                fill={AXIS_TEXT}
              >
                {fmtDay(t.at)}
              </text>
            ))}
          </svg>

          {hover !== null && view.pts[hover] && (
            <div
              className="pointer-events-none absolute z-10 rounded-lg border border-[#DCDCD6] bg-white/95 px-3 py-2 shadow-lg"
              style={{
                left: `${(view.totalPts[hover]!.x / W) * 100}%`,
                top: `${(view.totalPts[hover]!.y / H) * 100}%`,
                /* Edge-aware anchor: over the card's side gutters the tooltip
                   flips from centered to flush, so it never clips off-card. */
                transform:
                  view.totalPts[hover]!.x > W * 0.85
                    ? "translate(-92%, -108%)"
                    : view.totalPts[hover]!.x < W * 0.15
                      ? "translate(-8%, -108%)"
                      : "translate(-50%, -108%)",
              }}
            >
              <p className="max-w-[240px] truncate text-[12px] font-medium text-[#18181B]">
                {view.pts[hover]!.name}
              </p>
              <p className="mt-0.5 text-[11.5px] text-[#8A8A83]">
                {fmtDay(view.pts[hover]!.at)} — {view.pts[hover]!.total} findings ({view.pts[hover]!.severe} critical/high)
              </p>
            </div>
          )}
        </div>
      ) : view ? (
        /* One finished scan cannot make a trend — the flat full-width line the
            old code drew read as decorative noise, so now the window says what
            it has and what is missing. */
        <div className="flex h-[150px] items-center justify-center rounded-lg border border-dashed border-[#DCDCD6]">
          <p className="max-w-[420px] text-center text-[12.5px] text-[#8A8A83]">
            {view.pts[0]!.name} finished with {view.pts[0]!.total} finding
            {view.pts[0]!.total === 1 ? "" : "s"} ({view.pts[0]!.severe} critical/high) — run another scan
            to see the trend line bend.
          </p>
        </div>
      ) : (
        <div className="flex h-[150px] items-center justify-center rounded-lg border border-dashed border-[#DCDCD6]">
          <p className="text-[12.5px] text-[#8A8A83]">
            No finished scans in this window yet — run one from the zone above.
          </p>
        </div>
      )}
    </section>
  );
}
