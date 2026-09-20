"use client";

import { GRID_STROKE, riskColor, riskLabel } from "./chart-theme";

/**
 * Semicircular risk dial.
 *
 * Threshold ticks at 40 and 70 mark the band boundaries, so the reader can see
 * not just the score but how close it is to the next band. The numeric value
 * and the word are both rendered, so the SVG never carries meaning alone.
 */
export default function RiskGauge({ score, size = 132 }: { score: number; size?: number }) {
  const color = riskColor(score);
  const label = riskLabel(score);
  const r = size / 2 - 10;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = Math.PI * r;
  const progress = Math.min(Math.max(score, 0), 100) / 100;

  const arc = `M ${cx - r} ${cy} A ${r} ${r} 0 0 1 ${cx + r} ${cy}`;

  function tickAt(pct: number) {
    const angle = Math.PI * (1 - pct);
    const inner = r - 9;
    const outer = r + 3;
    return {
      x1: cx + inner * Math.cos(angle),
      y1: cy - inner * Math.sin(angle),
      x2: cx + outer * Math.cos(angle),
      y2: cy - outer * Math.sin(angle),
    };
  }

  const t40 = tickAt(0.4);
  const t70 = tickAt(0.7);

  return (
    <figure className="m-0 flex flex-col items-center">
      <svg
        width={size}
        height={size / 2 + 14}
        viewBox={`0 0 ${size} ${size / 2 + 14}`}
        role="img"
        aria-label={`Risk score ${score} out of 100 — ${label}`}
        /* SVG clips at its own bounds by default, which shaves the edges of the
           centred readout at some sizes. Nothing here should be clipped. */
        style={{ overflow: "visible" }}
      >
        <path d={arc} fill="none" stroke={GRID_STROKE} strokeWidth={7} strokeLinecap="round" />
        <path
          d={arc}
          fill="none"
          stroke={color}
          strokeWidth={7}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - progress)}
          style={{ transition: "stroke-dashoffset 700ms cubic-bezier(0.22,1,0.36,1)" }}
        />
        {/* Band boundaries: 40 = high, 70 = critical */}
        <line x1={t40.x1} y1={t40.y1} x2={t40.x2} y2={t40.y2} stroke="#5C6369" strokeWidth={1.25} />
        <line x1={t70.x1} y1={t70.y1} x2={t70.x2} y2={t70.y2} stroke="#5C6369" strokeWidth={1.25} />

        <text
          x={cx}
          y={cy - 10}
          textAnchor="middle"
          fill={color}
          fontSize={size / 3.4}
          fontWeight={700}
          fontFamily="var(--font-display)"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {score}
        </text>
        <text
          x={cx}
          y={cy + 6}
          textAnchor="middle"
          fill="#878E96"
          fontSize={9.5}
          fontFamily="var(--font-mono)"
          letterSpacing="0.1em"
        >
          / 100
        </text>
      </svg>
      <figcaption
        className="mt-0.5 font-mono text-[10.5px] font-semibold tracking-[0.16em] uppercase"
        style={{ color }}
      >
        {label}
      </figcaption>
    </figure>
  );
}
