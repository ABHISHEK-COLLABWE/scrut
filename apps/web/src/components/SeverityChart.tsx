"use client";

import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import {
  AXIS_TICK,
  GRID_STROKE,
  HOVER_FILL,
  SEV_COLOR,
  SEV_LABEL,
  SEV_ORDER,
  TOOLTIP_LABEL_STYLE,
  TOOLTIP_STYLE,
} from "./chart-theme";

/**
 * Findings by severity as a thin line with points — the reference's
 * Retention Trend treatment: quiet grid, labelled axis, one line connecting
 * dots, soft glow on the active point. No pies.
 */
export default function SeverityChart({ counts }: { counts: Record<string, number> }) {
  const data = SEV_ORDER.filter((s) => (counts[s] ?? 0) > 0).map((s) => ({
    key: s,
    name: SEV_LABEL[s]!,
    count: counts[s]!,
  }));

  if (data.length === 0) {
    return (
      <div className="flex h-[168px] items-center justify-center">
        <p className="font-mono text-[11px] text-mist">no findings</p>
      </div>
    );
  }

  const max = Math.max(...data.map((d) => d.count));
  // Single-series line, so the stroke takes the most severe step's color —
  // the line reads as "risk falling/rising across the ladder".
  const stroke = SEV_COLOR[data[0]!.key]!;

  return (
    <ResponsiveContainer width="100%" height={168}>
      <LineChart data={data} margin={{ top: 10, right: 14, left: -22, bottom: 0 }}>
        <CartesianGrid strokeDasharray="2 3" stroke={GRID_STROKE} vertical={false} />
        <XAxis
          dataKey="name"
          tick={AXIS_TICK}
          axisLine={{ stroke: GRID_STROKE }}
          tickLine={false}
        />
        <YAxis
          allowDecimals={false}
          tick={AXIS_TICK}
          axisLine={false}
          tickLine={false}
          domain={[0, Math.max(2, Math.ceil(max * 1.25))]}
        />
        <Tooltip
          cursor={{ stroke: HOVER_FILL, strokeWidth: 8 }}
          contentStyle={TOOLTIP_STYLE}
          labelStyle={TOOLTIP_LABEL_STYLE}
          formatter={(value) => [String(value), "findings"]}
        />
        <Line
          type="monotone"
          dataKey="count"
          stroke={stroke}
          strokeWidth={1.5}
          dot={{ r: 3.5, fill: stroke, strokeWidth: 0 }}
          activeDot={{ r: 5, fill: stroke, stroke: stroke, strokeOpacity: 0.35, strokeWidth: 6 }}
          isAnimationActive={false}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
