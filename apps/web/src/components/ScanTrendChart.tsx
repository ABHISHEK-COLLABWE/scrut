"use client";

import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceArea,
} from "recharts";
import {
  AXIS_TICK,
  DATA_INK,
  GRID_STROKE,
  SEV_COLOR,
  TOOLTIP_LABEL_STYLE,
  TOOLTIP_STYLE,
} from "./chart-theme";

type ScanPoint = { date: string; score: number; name: string };

/**
 * Risk score across scans.
 *
 * The shaded bands encode the same thresholds the gauge and the chips use, so
 * "is this improving?" is answerable from position alone instead of by reading
 * each dot.
 */
export default function ScanTrendChart({ scans }: { scans: ScanPoint[] }) {
  const data = scans.map((s) => ({ ...s, short: s.date.slice(5) }));
  const scores = scans.map((s) => s.score);
  const improving = scores.length > 1 && scores[scores.length - 1]! < scores[0]!;

  return (
    <div>
      <ResponsiveContainer width="100%" height={172}>
        <AreaChart data={data} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
          <defs>
            <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={DATA_INK} stopOpacity={0.22} />
              <stop offset="100%" stopColor={DATA_INK} stopOpacity={0.01} />
            </linearGradient>
          </defs>

          {/* Threshold bands, quietest possible so the data stays dominant. */}
          <ReferenceArea y1={70} y2={100} fill={SEV_COLOR.critical} fillOpacity={0.06} />
          <ReferenceArea y1={40} y2={70} fill={SEV_COLOR.high} fillOpacity={0.06} />

          <CartesianGrid strokeDasharray="2 3" stroke={GRID_STROKE} vertical={false} />
          <XAxis
            dataKey="short"
            tick={AXIS_TICK}
            axisLine={{ stroke: GRID_STROKE }}
            tickLine={false}
          />
          <YAxis
            domain={[0, 100]}
            ticks={[0, 25, 50, 75, 100]}
            tick={AXIS_TICK}
            axisLine={false}
            tickLine={false}
          />
          <Tooltip
            contentStyle={TOOLTIP_STYLE}
            labelStyle={TOOLTIP_LABEL_STYLE}
            formatter={(value) => [String(value) + "/100", "risk score"]}
            labelFormatter={(label) => `scan ${String(label)}`}
          />
          <Area
            type="monotone"
            dataKey="score"
            stroke={DATA_INK}
            strokeWidth={2}
            fill="url(#trendFill)"
            dot={{ fill: DATA_INK, r: 3.5, strokeWidth: 0 }}
            activeDot={{ r: 5, fill: DATA_INK }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>

      <p className="mt-1 font-mono text-[10.5px] text-mist">
        {improving ? "trend: improving — score is falling" : "trend: not improving — check the newest findings"}
      </p>
    </div>
  );
}
