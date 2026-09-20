"use client";

import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip } from "recharts";
import {
  ATTACK_COLOR,
  TOOLTIP_STYLE,
  TOOLTIP_LABEL_STYLE,
  TOOLTIP_ITEM_STYLE,
  attackLabel,
} from "./chart-theme";

/**
 * Attack surface mix. The centre number is the count of distinct vectors we
 * exercised — "8 vectors" is more meaningful to a builder than a bare
 * percentage, and it's the number they'd repeat to a teammate.
 */
export default function AttackTypeChart({ counts }: { counts: Record<string, number> }) {
  const data = Object.entries(counts)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([key, value], i) => ({
      key,
      name: attackLabel(key),
      value,
      fill: ATTACK_COLOR[i % ATTACK_COLOR.length]!,
    }));

  if (data.length === 0) {
    return (
      <div className="flex h-[168px] items-center justify-center">
        <p className="font-mono text-[11px] text-mist">no attacks logged</p>
      </div>
    );
  }

  const total = data.reduce((sum, d) => sum + d.value, 0);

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

        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="num text-[24px]">{data.length}</span>
          <span className="kicker mt-0.5">{data.length === 1 ? "vector" : "vectors"}</span>
        </div>
      </div>

      <ul className="mt-2 max-h-[132px] overflow-y-auto">
        {data.map((d) => (
          <li key={d.key} className="legend-row">
            <span className="sw" style={{ background: d.fill }} aria-hidden="true" />
            <span className="nm normal-case">{d.name}</span>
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
