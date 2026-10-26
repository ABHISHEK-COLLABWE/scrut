"use client";

import { useMemo, useState } from "react";

/* The "Threat Anomalies" card the dashboard mock carries, wired to real data:
   one flowing wave per finished scan — the deep green stream is total
   findings, the lighter line inside it is the critical-and-high share — with
   range tabs that genuinely filter the window. No fake points: the wave only
   bends where scans happened, each real point is marked with a dot whose
   tooltip names the run, and an empty window says so instead of drawing a
   decorative wave. The breathing glow beneath it is design only: redrawn
   from the same real paths, so no second dataset is implied. */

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
    const atY = (v: number) => baseline - (v / yMax) * plotH * 0.92;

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

    return { pts, totalPts, severePts, area, severeLine, ticks, yMax };
  }, [series, meta.ms, nowMs]);

  return (
    <section className="mb-4 rounded-xl border border-[#E7E7E3] bg-white p-5 shadow-[0_1px_2px_rgba(20,20,15,0.04)]">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div>
          <p className="text-[14px] font-semibold tracking-[-0.01em] text-[#18181B]">Threat Anomalies</p>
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

      {view ? (
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="mt-3 h-auto w-full"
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

          {[1, 2, 3].map((k) => {
            const y = PAD.top + ((H - PAD.bottom - PAD.top) * k) / 3;
            return <line key={k} x1={PAD.left} x2={W - PAD.right} y1={y} y2={y} stroke={GRID} strokeWidth="1" />;
          })}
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

          {view.totalPts.map((p, i) => (
            <circle key={view.pts[i]!.id} cx={p.x} cy={p.y} r="3.5" fill="#FFFFFF" stroke={GREEN_LINE} strokeWidth="1.5">
              {/* <title> children must be one string — JSX with multiple
                  interpolated parts reaches React as an array, which it
                  refuses to flatten into SVG title text. */}
              <title>{`${view.pts[i]!.name} — ${view.pts[i]!.total} findings (${view.pts[i]!.severe} critical/high)`}</title>
            </circle>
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
