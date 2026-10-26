"use client";

import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { SEV_COLOR, SEV_LABEL, SEV_ORDER } from "./chart-theme";

/**
 * The dashboard's one chart: the severity mix of every finding found so far.
 *
 * It replaced a line chart of risk-and-date, which was the wrong shape for the
 * data: a scan's score is not a measurement of the same thing changing over
 * time (the model, the panel and the attack pack all change between runs), so
 * the line drew a "trend" through unrelated runs. A pie answers the question
 * the findings table poses — what is the mix, and how much of it is critical.
 *
 * Client-side because the tooltips are interactive; the page stays a server
 * component.
 */

const TOOLTIP_STYLE = {
  background: "#141414",
  border: "1px solid #2A2A2A",
  borderRadius: 10,
  fontFamily: "var(--font-geist), var(--font-poppins), system-ui, sans-serif",
  fontSize: 12.5,
  padding: "10px 12px",
  color: "#F2F2F2",
} as const;

/**
 * Whole-number shares that add up to exactly 100.
 *
 * Rounding each slice on its own printed a legend of 12 + 35 + 25 + 29 = 101%,
 * which is the kind of wrong a reader notices in a report about numbers.
 * Largest-remainder rounding gives the leftover points to the slices that lost
 * the most, so the column sums to 100 by construction.
 */
function shares(values: number[], total: number): number[] {
  const exact = values.map((v) => (v / total) * 100);
  const out = exact.map(Math.floor);
  let left = 100 - out.reduce((a, b) => a + b, 0);
  const byFraction = exact
    .map((v, i) => ({ i, fraction: v - Math.floor(v) }))
    .sort((a, b) => b.fraction - a.fraction);
  for (let k = 0; left > 0 && byFraction.length > 0; k += 1, left -= 1) {
    const slice = byFraction[k % byFraction.length];
    if (!slice) break;
    out[slice.i] = (out[slice.i] ?? 0) + 1;
  }
  return out;
}

export function SeverityPie({
  counts,
  scans,
}: {
  /** Findings per severity name, as returned by countBySeverity. */
  counts: Record<string, number>;
  scans: number;
}) {
  const slices = SEV_ORDER.filter((s) => (counts[s] ?? 0) > 0).map((s) => ({
    key: s,
    label: SEV_LABEL[s] ?? s,
    value: counts[s] ?? 0,
    color: SEV_COLOR[s] ?? "var(--color-mist)",
  }));
  const total = slices.reduce((sum, s) => sum + s.value, 0);
  const pct = shares(
    slices.map((s) => s.value),
    total
  );

  return (
    <section
      className="ref-card flex h-full min-h-0 flex-col"
      aria-label="Findings by severity"
    >
      <div className="px-5 pt-5">
        <h2 className="text-[17px] font-semibold tracking-[-0.01em]">
          Findings by severity
        </h2>
        <p className="mt-1 text-[14px] text-[#9A9A9A]">
          {total === 0
            ? `No findings across ${scans} scan${scans === 1 ? "" : "s"}.`
            : `All ${total} finding${total === 1 ? "" : "s"} from ${scans} scan${
                scans === 1 ? "" : "s"
              }.`}
        </p>
      </div>

      {total === 0 ? (
        <div className="flex flex-1 items-center justify-center px-5 pb-5">
          <p className="font-mono text-[11.5px] text-[#6E6E6E]">
            Nothing to break down yet.
          </p>
        </div>
      ) : (
        // Donut and legend travel together, centred in the leftover height.
        // The card is ~800px tall on a desktop, so pinning the donut to the
        // top (or the legend to the bottom) left a 200px hole between the two.
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-5 pb-5 pt-2">
          {/* The donut is decoration for the numbers beside it: the legend
              carries every slice's name and count, so severity is never
              communicated by hue alone. Square and width-capped rather than
              stretched to the card, which would scale the pie to the card's
              height. */}
          <div
            className="relative aspect-square w-full max-w-[260px]"
            role="img"
            aria-label={slices.map((s) => `${s.label}: ${s.value}`).join(", ")}
          >
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={slices}
                  dataKey="value"
                  nameKey="label"
                  innerRadius="58%"
                  outerRadius="86%"
                  paddingAngle={1.5}
                  stroke="#0A0A0A"
                  strokeWidth={2}
                  isAnimationActive={false}
                >
                  {slices.map((s) => (
                    <Cell key={s.key} fill={s.color} />
                  ))}
                </Pie>
                <Tooltip
                  contentStyle={TOOLTIP_STYLE}
                  itemStyle={{ color: "#F2F2F2" }}
                  formatter={(value, name) => [
                    `${Number(value)} (${
                      pct[slices.findIndex((s) => s.label === name)] ?? 0
                    }%)`,
                    String(name),
                  ]}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="num text-[30px] leading-none text-[#fcfcfc]">{total}</span>
              <span className="mt-1 font-mono text-[10.5px] text-[#6E6E6E]">
                {total === 1 ? "finding" : "findings"}
              </span>
            </div>
          </div>

          <ul className="flex w-full flex-col gap-1.5">
            {slices.map((s, i) => (
              <li key={s.key} className="flex items-center gap-2 text-[13px]">
                <span
                  className="h-2 w-2 shrink-0 rounded-full"
                  style={{ background: s.color }}
                  aria-hidden="true"
                />
                <span className="text-[#c9c9c9]">{s.label}</span>
                <span className="num ml-auto text-[#fcfcfc]">{s.value}</span>
                <span className="w-9 text-right font-mono text-[10.5px] text-[#6E6E6E]">
                  {pct[i]}%
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
