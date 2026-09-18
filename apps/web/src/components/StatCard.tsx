import Icon, { type IconName } from "./Icon";

/**
 * A KPI tile. The number is the point — large, tabular, colour-coded only
 * when the value itself carries a warning. The label sits above it and an
 * optional context line below, so the tile is readable without a tooltip.
 */
export default function StatCard({
  label,
  value,
  unit,
  hint,
  tone = "fog",
  icon,
}: {
  label: string;
  value: string | number;
  unit?: string;
  hint?: string;
  tone?: "fog" | "crit" | "high" | "ok" | "mist";
  icon?: IconName;
}) {
  const toneClass =
    tone === "crit"
      ? "text-crit"
      : tone === "high"
        ? "text-high"
        : tone === "ok"
          ? "text-ok"
          : tone === "mist"
            ? "text-mist"
            : "text-fog";

  return (
    <div className="panel px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="kicker">{label}</span>
        {icon && <Icon name={icon} size={13} className="text-mist" />}
      </div>
      <p className={`num mt-1.5 text-[26px] ${toneClass}`}>
        {value}
        {unit && <span className="ml-1 font-mono text-[12px] font-normal text-mist">{unit}</span>}
      </p>
      {hint && <p className="mt-1 truncate font-mono text-[10.5px] text-mist">{hint}</p>}
    </div>
  );
}
