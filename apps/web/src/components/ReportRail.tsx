import Icon from "./Icon";
import RiskGauge from "./RiskGauge";
import { SEV_COLOR, SEV_LABEL, SEV_ORDER } from "./chart-theme";

/**
 * The report rail — the one element this product is remembered by.
 *
 * A sticky instrument column that answers "how bad, what mix, what happened
 * when, and where do I go next" without the reader scrolling. Everything else
 * on the page stays quiet and gridded so this column carries the weight.
 */
export default function ReportRail({
  sourceName,
  status,
  riskScore,
  counts,
  total,
  vectors,
  live,
  startedAt,
  duration,
  engine,
  index,
}: {
  sourceName: string;
  status: string;
  riskScore: number | null;
  counts: Record<string, number>;
  total: number;
  vectors: number;
  live: boolean;
  startedAt?: string;
  duration?: string;
  engine?: string;
  index: Array<{ href: string; label: string; count?: number }>;
}) {
  const statusTone =
    status === "done" ? "text-ok" : status === "failed" ? "text-crit" : "text-amber";

  return (
    <aside className="rail" aria-label="Scan summary">
      {/* Target + status */}
      <div className="border-b border-line px-3 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="kicker">target</span>
          <span className={`flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-wider ${statusTone}`}>
            {live && <span className="cursor-blink h-1.5 w-1.5 rounded-full bg-crit" />}
            {status}
          </span>
        </div>
        <p className="mt-1 truncate font-display text-[15px] font-semibold" title={sourceName}>
          {sourceName}
        </p>
      </div>

      {/* The dial */}
      <div className="flex justify-center border-b border-line py-3">
        <RiskGauge score={riskScore ?? 0} size={124} />
      </div>

      {/* Severity legend with live counts */}
      <div className="border-b border-line py-2">
        <p className="kicker px-3 pb-1">severity mix</p>
        {SEV_ORDER.map((s) => {
          const n = counts[s] ?? 0;
          return (
            <div className="legend-row" key={s} style={{ opacity: n === 0 ? 0.35 : 1 }}>
              <span className="sw" style={{ background: SEV_COLOR[s] }} aria-hidden="true" />
              <span className="nm">{SEV_LABEL[s]}</span>
              <span className="ct">{n}</span>
            </div>
          );
        })}
      </div>

      {/* Machine facts */}
      <dl className="border-b border-line px-3 py-2.5 text-[11px]">
        <Fact label="findings" value={String(total)} />
        <Fact label="vectors" value={String(vectors)} />
        {startedAt && <Fact label="started" value={startedAt} />}
        {duration && <Fact label="duration" value={duration} />}
        {engine && <Fact label="engine" value={engine} />}
      </dl>

      {/* Section index */}
      <nav className="rail-index py-1.5" aria-label="Report sections">
        {index.map((item) => (
          <a key={item.href} href={item.href}>
            <span className="flex items-center gap-1.5">
              <Icon name="arrow-right" size={11} />
              {item.label}
            </span>
            {item.count != null && <span className="num-mono">{item.count}</span>}
          </a>
        ))}
      </nav>
    </aside>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-2 py-[3px]">
      <dt className="font-mono text-[10px] uppercase tracking-[0.1em] text-mist">{label}</dt>
      <dd className="num-mono truncate text-[11.5px] text-fog" title={value}>
        {value}
      </dd>
    </div>
  );
}
