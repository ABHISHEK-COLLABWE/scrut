"use client";

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
  LabelList,
} from "recharts";
import {
  AXIS_TICK,
  DATA_INK,
  GRID_STROKE,
  HOVER_FILL,
  SEV_COLOR,
  SEV_LABEL,
  SEV_ORDER,
  TOOLTIP_LABEL_STYLE,
  TOOLTIP_STYLE,
} from "./chart-theme";

/**
 * Absolutes by severity. Each bar is labelled with its value so the reader
 * never has to trace a gridline back to the axis to know a number.
 */
export default function SeverityChart({ counts }: { counts: Record<string, number> }) {
  const data = SEV_ORDER.filter((s) => (counts[s] ?? 0) > 0).map((s) => ({
    key: s,
    name: SEV_LABEL[s]!,
    count: counts[s]!,
    fill: SEV_COLOR[s]!,
  }));

  if (data.length === 0) {
    return (
      <div className="flex h-[168px] items-center justify-center">
        <p className="font-mono text-[11px] text-mist">no findings</p>
      </div>
    );
  }

  const max = Math.max(...data.map((d) => d.count));

  return (
    <ResponsiveContainer width="100%" height={168}>
      <BarChart data={data} margin={{ top: 18, right: 6, left: -22, bottom: 0 }} barCategoryGap="28%">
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
          domain={[0, Math.max(1, Math.ceil(max * 1.25))]}
        />
        <Tooltip
          cursor={{ fill: HOVER_FILL }}
          contentStyle={TOOLTIP_STYLE}
          labelStyle={TOOLTIP_LABEL_STYLE}
          formatter={(value) => [String(value), "findings"]}
        />
        <Bar dataKey="count" radius={[3, 3, 0, 0]} isAnimationActive={false}>
          {data.map((d) => (
            <Cell key={d.key} fill={d.fill} />
          ))}
          <LabelList
            dataKey="count"
            position="top"
            offset={6}
            style={{
              fill: DATA_INK,
              fontSize: 11,
              fontFamily: "var(--font-mono)",
              fontWeight: 600,
            }}
          />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
