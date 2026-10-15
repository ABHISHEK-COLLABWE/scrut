import Link from "next/link";
import { listScans } from "@/lib/scans";
import { getVisitorId } from "@/lib/visitor";
import { FREE_SCAN_LIMIT, PAYWALL_ENABLED } from "@/lib/trials";
import Nav from "@/components/Nav";
import Panel from "@/components/Panel";
import { riskColor, riskLabel } from "@/components/chart-theme";
import StatCard from "@/components/StatCard";
import Icon from "@/components/Icon";
import SeverityChart from "@/components/SeverityChart";
import { countBySeverity } from "@/components/chart-theme";

export const dynamic = "force-dynamic";

export default async function Account() {
  const visitorId = await getVisitorId();
  const scans = visitorId ? await listScans(visitorId) : [];
  const completed = scans.filter((s) => s.status === "done");
  const used = completed.length;
  const left = Math.max(0, FREE_SCAN_LIMIT - used);

  const allFindings = completed.flatMap((s) => s.findings);
  const sevCounts = countBySeverity(allFindings);
  const latestScore = completed[0]?.riskScore ?? 0;
  const avgScore =
    completed.length > 0
      ? Math.round(completed.reduce((sum, s) => sum + (s.riskScore ?? 0), 0) / completed.length)
      : 0;

  return (
    <main className="min-h-screen">
      <Nav />
      <div className="mx-auto max-w-[900px] space-y-3 px-4 py-5">
        <div>
          <h1 className="font-display text-[22px] font-semibold leading-tight">Your scans</h1>
          <p className="mt-0.5 font-mono text-[11px] text-mist">
            stored in this browser only · no account needed
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="scans" value={completed.length} icon="target" hint={`${used} counted toward free`} />
          <StatCard label="findings" value={allFindings.length} icon="list" hint="across all projects" />
          <StatCard
            label="critical"
            value={sevCounts.critical ?? 0}
            tone={(sevCounts.critical ?? 0) > 0 ? "crit" : "ok"}
            icon="alert"
          />
          <StatCard label="avg risk" value={avgScore} unit="/100" icon="gauge" />
        </div>

        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <Panel label="exposure">
            <div className="flex flex-col items-center gap-1">
              <p className="num text-[38px]" style={{ color: riskColor(latestScore) }}>
                {latestScore}
                <span className="ml-1 font-mono text-[12px] font-normal text-mist">/ 100</span>
              </p>
              <p className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.16em]" style={{ color: riskColor(latestScore) }}>
                {riskLabel(latestScore)}
              </p>
              <p className="font-mono text-[11px] text-mist">most recent scan</p>
            </div>
          </Panel>
          <Panel label="findings by severity" meta={`${allFindings.length} total`}>
            <SeverityChart counts={sevCounts} />
          </Panel>
        </div>

        {PAYWALL_ENABLED && (
          <Panel label="scan allowance" meta={`${left} of ${FREE_SCAN_LIMIT} left`}>
            <div className="flex items-center gap-3">
              <div className="flex gap-1.5" aria-hidden="true">
                {Array.from({ length: FREE_SCAN_LIMIT }).map((_, i) => (
                  <span
                    key={i}
                    className="h-2.5 w-12 rounded-[2px]"
                    style={{ background: i < left ? "var(--color-fog)" : "var(--color-line)" }}
                  />
                ))}
              </div>
              <p className="font-mono text-[11.5px] text-mist">
                {left > 0
                  ? `demo scans don't count — you have ${left} left`
                  : "all free scans used — join the waitlist for paid tiers"}
              </p>
            </div>
            {left === 0 && (
              <Link href="/scan/new" className="btn btn-ghost mt-3">
                Join the waitlist
              </Link>
            )}
          </Panel>
        )}

        <Panel label="projects" meta={`${scans.length}`} bodyClassName="">
          {scans.length === 0 ? (
            <p className="p-5 text-center font-mono text-[11.5px] text-mist">no projects scanned yet</p>
          ) : (
            <ul className="divide-y divide-line">
              {scans.map((s) => (
                <li key={s.id}>
                  <Link
                    href={`/scan/${s.id}`}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 transition-colors hover:bg-panel-2"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Icon name="file" size={14} className="shrink-0 text-mist" />
                      <span className="truncate text-[13.5px] font-medium">{s.sourceName}</span>

                    </span>
                    <span className="flex shrink-0 items-center gap-3">
                      <span className="num-mono text-[11.5px] text-mist">
                        {s.findings.length} findings
                      </span>
                      <span className="num-mono text-[11.5px]" style={{ color: "var(--color-mist)" }}>
                        {s.riskScore != null ? `${s.riskScore}/100` : "—"}
                      </span>
                      <Icon name="arrow-right" size={12} className="text-mist" />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel label="session">
          <form action="/api/auth/signout" method="post">
            <button type="submit" className="btn btn-ghost">
              Sign out
            </button>
          </form>
        </Panel>
      </div>
    </main>
  );
}
