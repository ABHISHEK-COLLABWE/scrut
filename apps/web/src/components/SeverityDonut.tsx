"use client";

import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import {
  SEV_COLOR,
  SEV_LABEL,
  SEV_ORDER,
  TOOLTIP_STYLE,
  TOOLTIP_LABEL_STYLE,
  TOOLTIP_ITEM_STYLE,
} from "./chart-theme";

/**
 * Share-of-findings by severity.
 *
 * The donut answers "what's the mix"; the labelled legend underneath carries
 * the actual counts, so the chart still communicates with the colours stripped
 * out (colour-blind readers, greyscale printing, screenshots in a deck).
 */
export default function SeverityDonut({ counts }: { counts: Record<string, number> }) {
  const data = SEV_ORDER.filter((s) => (counts[s] ?? 0) > 0).map((s) => ({
    key: s,
    name: SEV_LABEL[s]!,
    value: counts[s]!,
    fill: SEV_COLOR[s]!,
  }));

  const total = data.reduce((sum, d) => sum + d.value, 0);

  if (total === 0) {
    return (
      <div className="flex h-[168px] items-center justify-center">
        <p className="font-mono text-[11px] text-mist">no findings</p>
      </div>
    );
  }

  return (
    <div>
      <div className="relative">
        <ResponsiveContainer width="100%" height={158}>
          <PieChart>
            <Pie
              data={data}
              dataKey="value"
              nameKey="name"
              innerRadius="64%"
              outerRadius="96%"
              paddingAngle={2}
              stroke="none"
              startAngle={90}
              endAngle={-270}
            >
              {data.map((d) => (
                <Cell key={d.key} fill={d.fill} />
              ))}
            </Pie>
            <Tooltip
              contentStyle={TOOLTIP_STYLE}
              itemStyle={TOOLTIP_ITEM_STYLE}
              labelStyle={TOOLTIP_LABEL_STYLE}
              formatter={(value, name) => [String(value), String(name)]}
            />
          </PieChart>
        </ResponsiveContainer>

        {/* Centre readout — the headline number the donut exists to frame. */}
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="num text-[24px]">{total}</span>
          <span className="kicker mt-0.5">findings</span>
        </div>
      </div>

      <ul className="mt-2">
        {data.map((d) => (
          <li key={d.key} className="legend-row">
            <span className="sw" style={{ background: d.fill }} aria-hidden="true" />
            <span className="nm">{d.name}</span>
            <span className="ct">
              {d.value}
              <span className="ml-1 font-normal text-mist">
                {Math.round((d.value / total) * 100)}%
              </span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
