import Icon, { ATTACK_ICON } from "./Icon";
import { SEV_COLOR, attackLabel } from "./chart-theme";

/**
 * Coverage / count by attack vector.
 *
 * A second donut would force the reader to match colours between two charts.
 * Labelled horizontal bars compare magnitudes directly and each row keeps its
 * own name and count, which is what the data-viz rules ask for.
 */
export default function AttackCoverage({
  counts,
  emptyLabel = "nothing matched this vector",
}: {
  counts: Record<string, number>;
  emptyLabel?: string;
}) {
  const rows = Object.entries(counts)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);

  if (rows.length === 0) {
    return <p className="font-mono text-[11px] text-mist">{emptyLabel}</p>;
  }

  const max = Math.max(...rows.map(([, n]) => n));

  return (
    <div>
      {rows.map(([key, count], i) => {
        const color = SEV_COLOR[["critical", "high", "medium", "low", "info"][i % 5]!]!;
        const label = attackLabel(key);
        return (
          <div className="cov-row" key={key}>
            <span className="cov-label flex min-w-0 items-center gap-2">
              <Icon name={ATTACK_ICON[key] ?? "alert"} size={13} className="shrink-0 text-mist" />
              <span className="truncate font-mono text-[11px] text-mist" title={label}>
                {label}
              </span>
            </span>
            <span className="cov-track">
              <span
                className="cov-fill block"
                style={{ width: `${Math.max(4, (count / max) * 100)}%`, background: color }}
              />
            </span>
            <span className="cov-count num-mono text-right text-[12.5px] font-semibold">{count}</span>
          </div>
        );
      })}
    </div>
  );
}
