"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

/**
 * The dashboard's chart panels, in the reference's SOC styling:
 * monochrome greys, hairline grids, labelled data, red/green deltas.
 *
 * Client-side because the volume window select and tooltips are interactive;
 * the page itself stays a server component.
 */

const GREY = { light: "#E6E6E6", mid: "#9A9A9A", dim: "#5A5A5A", faint: "#2E2E2E" };
const GRID = "#1F1F1F";
const SANS = "var(--font-geist), var(--font-poppins), system-ui, sans-serif";

const TOOLTIP_STYLE = {
  background: "#141414",
  border: "1px solid #2A2A2A",
  borderRadius: 10,
  fontFamily: SANS,
  fontSize: 12.5,
  padding: "10px 12px",
  color: "#F2F2F2",
} as const;

/** Green pill for a metric moving the good direction; red when it worsens. */
export function DeltaPill({
  value,
  good,
}: {
  /** Percentage as a signed number, or a preformatted string like "2.4pp". */
  value: number | string;
  /** Which direction is the good one; defaults to down (fewer threats). */
  good?: "up" | "down";
}) {
  const goodIsUp = good === "up";
  const raw = typeof value === "string" ? parseFloat(value) : value;
  const improving = Number.isNaN(raw) ? false : raw >= 0 ? goodIsUp : !goodIsUp;
  const text =
    typeof value === "string" && value.endsWith("pp")
      ? value
      : `${Math.abs(raw).toFixed(1)}%`;
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-medium"
      style={{
        color: improving ? "var(--color-ok)" : "var(--color-crit)",
        background: improving ? "rgba(63,214,143,0.09)" : "rgba(255,107,107,0.09)",
      }}
    >      {(raw >= 0 ? "↗" : "↘")} {text}
    </span>
  );
}

/** Per-day stacked bars, CSAT-style: slim pill segments. */
export function StackedBars({
  data,
  title,
  subtitle,
  keys,
}: {
  data: Array<{ label: string } & Record<string, number | string>>;
  title: string;
  subtitle: string;
  keys: Array<{ key: string; label: string; color: string }>;
}) {
  return (
    <section className="ref-card">
      <h2 className="px-5 pt-5 text-[17px] font-semibold tracking-[-0.01em]">{title}</h2>
      <p className="px-5 pb-2 pt-1 text-[14px] text-[#9A9A9A]">{subtitle}</p>
      <div className="h-[280px] px-3 pb-3">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }} barCategoryGap="42%">
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fill: GREY.dim, fontSize: 12.5, fontFamily: SANS }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis hide />
            <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: "rgba(255,255,255,0.04)" }} />
            {keys.map((k, i) => (
              <Bar
                key={k.key}
                dataKey={k.key}
                stackId="a"
                fill={k.color}
                barSize={18}
                // Round only the stack's outer ends: first segment rounds its
                // top, last its bottom — the reference's capsule bars.
                radius={i === 0 ? [4, 4, 0, 0] : i === keys.length - 1 ? [0, 0, 4, 4] : 0}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 px-5 pb-5">
        {keys.map((k) => (
          <span key={k.key} className="flex items-center gap-1.5 text-[12.5px] text-[#C9C9C9]">
            <span className="h-2 w-2 rounded-[2px]" style={{ background: k.color }} aria-hidden="true" />
            {k.label}
          </span>
        ))}
      </div>
    </section>
  );
}

/** Labelled single-series trend line, "Median first reply" style. */
export function TrendLine({
  data,
  title,
  subtitle,
  delta,
  deltaGood,
  valueSuffix,
}: {
  data: Array<{ label: string; value: number; text: string }>;
  title: string;
  subtitle: string;
  delta: number | string | null;
  /** Which direction the delta is good; passed straight to DeltaPill. */
  deltaGood?: "up" | "down";
  /** Units line, e.g. "minutes · Mon–Sun". */
  valueSuffix: string;
}) {
  return (
    <section className="ref-card">
      <div className="flex items-center gap-3 px-5 pt-5">
        <h2 className="text-[17px] font-semibold tracking-[-0.01em]">{title}</h2>
        {delta && <DeltaPill value={delta} good={deltaGood} />}
      </div>
      <p className="px-5 pb-2 pt-1 text-[14px] text-[#9A9A9A]">{subtitle}</p>
      <div className="h-[220px] px-3 pb-2">
        <ResponsiveContainer width="100%" height="100%">
          {/* Wide left margin so the first point's label ("100") has room
              instead of clipping at the card edge. */}
          <LineChart data={data} margin={{ top: 26, right: 18, bottom: 0, left: 18 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis
              dataKey="label"
              tick={{ fill: GREY.dim, fontSize: 12.5, fontFamily: SANS }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis hide domain={["dataMin - 1", "dataMax + 1"]} />
            <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ stroke: GREY.faint }} />
            <Line
              type="monotone"
              dataKey="value"
              stroke="#B9B9B9"
              strokeWidth={1.6}
              dot={{ r: 3.5, fill: "#B9B9B9", strokeWidth: 0 }}
              activeDot={{ r: 4.5, fill: "#E6E6E6" }}
            >
              {/* The rendered text ("5.4m") travels in `text`; a raw number
                  here would read as a bare decimal. */}
              <LabelList dataKey="text" position="top" fill="#D6D6D6" fontSize={12.5} fontFamily={SANS} />
            </Line>
          </LineChart>
        </ResponsiveContainer>
      </div>
      <p className="px-5 pb-4 text-right text-[11px] text-[#6E6E6E]">{valueSuffix}</p>
    </section>
  );
}
