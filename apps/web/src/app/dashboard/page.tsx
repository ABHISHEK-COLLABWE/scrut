import Link from "next/link";
import { listScans } from "@/lib/scans";
import { getVisitorId } from "@/lib/visitor";
import { FREE_SCAN_LIMIT, PAYWALL_ENABLED } from "@/lib/trials";
import Nav from "@/components/Nav";
import Panel from "@/components/Panel";
import StatCard from "@/components/StatCard";
import Icon from "@/components/Icon";
import SeverityChip from "@/components/SeverityChip";
import SeverityDonut from "@/components/SeverityDonut";
import SeverityChart from "@/components/SeverityChart";
import AttackTypeChart from "@/components/AttackTypeChart";
import ScanTrendChart from "@/components/ScanTrendChart";
import RiskGauge from "@/components/RiskGauge";
import FindingsExplorer from "@/components/FindingsExplorer";
import {
  SEV_COLOR,
  SEV_ORDER,
  countByAttack,
  countBySeverity,
  riskColor,
} from "@/components/chart-theme";

export const dynamic = "force-dynamic";

export default async function Dashboard() {
  const visitorId = await getVisitorId();
  const scans = visitorId ? await listScans(visitorId) : [];
  const completed = scans.filter((s) => s.status === "done");
  const usedForTrials = completed.length;
  const left = Math.max(0, FREE_SCAN_LIMIT - usedForTrials);

  const allFindings = completed.flatMap((s) => s.findings);
  const sevCounts = countBySeverity(allFindings);
  const attackCounts = countByAttack(allFindings);
  const vectors = Object.keys(attackCounts).length;

  const latest = completed[0];
  const avgScore =
    completed.length > 0
      ? Math.round(
          completed.reduce((sum, s) => sum + (s.riskScore ?? 0), 0) /
            completed.length,
        )
      : 0;

  const trend = completed
    .slice()
    .reverse()
    .map((s) => ({
      date: s.createdAt.toISOString().slice(0, 10),
      score: s.riskScore ?? 0,
      name: s.sourceName,
    }));

  const critical = sevCounts.critical ?? 0;

  return (
    <main className="min-h-screen">
      <Nav />
      <div className="mx-auto max-w-[1180px] space-y-3 px-4 py-5">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-[22px] font-semibold leading-tight">
              Security overview
            </h1>
            <p className="mt-0.5 font-mono text-[11px] text-mist">
              {completed.length} {completed.length === 1 ? "scan" : "scans"} ·{" "}
              {allFindings.length} findings · {vectors} attack vectors exercised
            </p>
          </div>
          <div className="flex gap-2">
            <Link href="/scan/new" className="btn btn-primary">
              <Icon name="target" size={14} />
              New scan
            </Link>
            <Link href="/scan/demo" className="btn btn-ghost">
              Run demo
            </Link>
          </div>
        </div>

        {scans.length === 0 ? (
          <Panel label="no scans yet">
            <div className="flex flex-col items-center gap-3 py-10 text-center">
              <Icon name="target" size={26} className="text-mist" />
              <div>
                <p className="font-display text-[16px] font-semibold">
                  Run your first scan
                </p>
                <p className="mt-1 max-w-md font-mono text-[11.5px] text-mist">
                  upload a .zip of your project, or run the demo to see a full
                  report first
                </p>
              </div>
              <div className="mt-1 flex gap-2">
                <Link href="/scan/new" className="btn btn-primary">
                  Upload a project
                </Link>
                <Link href="/scan/demo" className="btn btn-ghost">
                  Try the demo
                </Link>
              </div>
            </div>
          </Panel>
        ) : (
          <>
            {/* KPI strip — the four numbers that frame everything below. */}
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard
                label="scans run"
                value={completed.length}
                icon="target"
                hint={`${left} of ${FREE_SCAN_LIMIT} free remaining`}
              />
              <StatCard
                label="findings"
                value={allFindings.length}
                icon="list"
                hint={`across ${vectors} attack vectors`}
              />
              <StatCard
                label="critical"
                value={critical}
                tone={critical > 0 ? "crit" : "ok"}
                icon="alert"
                hint={critical > 0 ? "fix these first" : "none outstanding"}
              />
              <StatCard
                label="avg risk"
                value={avgScore}
                unit="/100"
                tone={avgScore >= 60 ? "crit" : avgScore >= 30 ? "high" : "ok"}
                icon="gauge"
                hint="mean across all scans"
              />
            </div>

            {/* Chart grid row 1 — current state at a glance. */}
            <div className="grid gap-3 lg:grid-cols-3">
              <Panel
                label="latest risk"
                meta={
                  latest
                    ? latest.createdAt.toISOString().slice(5, 10)
                    : undefined
                }
              >
                <div className="flex flex-col items-center">
                  <RiskGauge score={latest?.riskScore ?? 0} size={134} />
                  <p
                    className="mt-2 truncate font-mono text-[11.5px] text-mist"
                    title={latest?.sourceName}
                  >
                    {latest?.sourceName}
                  </p>
                  {latest?.riskScore != null && (
                    <div className="mt-2">
                      <Link
                        href={`/scan/${latest.id}`}
                        className="btn btn-ghost px-3 py-1 text-[12px]"
                      >
                        Open report
                        <Icon name="arrow-right" size={12} />
                      </Link>
                    </div>
                  )}
                </div>
              </Panel>

              <Panel
                label="severity mix"
                meta={`${allFindings.length} findings`}
              >
                <SeverityDonut counts={sevCounts} />
              </Panel>

              <Panel label="attack surface" meta={`${vectors} vectors`}>
                <AttackTypeChart counts={attackCounts} />
              </Panel>
            </div>

            {/* Chart grid row 2 — absolutes and direction of travel. */}
            <div className="grid gap-3 lg:grid-cols-3">
              <Panel label="severity counts">
                <SeverityChart counts={sevCounts} />
              </Panel>
              <div className="lg:col-span-2">
                <Panel label="risk over time" meta={`${trend.length} scans`}>
                  {trend.length >= 2 ? (
                    <ScanTrendChart scans={trend} />
                  ) : (
                    <p className="py-12 text-center font-mono text-[11.5px] text-mist">
                      needs at least two scans to plot a trend
                    </p>
                  )}
                </Panel>
              </div>
            </div>

            {/* Everything found, filterable — the working surface. */}
            <FindingsExplorer
              findings={allFindings.map((f) => ({
                id: f.id,
                severity: f.severity,
                title: f.title,
                whatIsWrong: f.whatIsWrong,
                whyItMatters: f.whyItMatters,
                howToFix: f.howToFix,
                cwe: f.cwe,
                path: f.path,
                lines: f.lines,
                source: f.source,
                confidence: f.confidence,
                attackType: f.attackType,
                exploitPath: f.exploitPath,
                remediation: f.remediation,
                // Agreement travels with the finding, so the badge and the
                // "agreed by 2+" filter work across the whole history. No panel
                // size is passed here: the dashboard spans scans that may each
                // have been reviewed by a different number of models.
                models: f.models,
                corroboration: f.corroboration,
                disputed: f.disputed,
              }))}
            />

            {/* History */}
            <Panel
              label="scan history"
              meta={`${scans.length} total`}
              bodyClassName=""
            >
              <div className="overflow-x-auto">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th scope="col">Project</th>
                      <th scope="col">When</th>
                      <th scope="col">Status</th>
                      <th scope="col">Severity split</th>
                      <th scope="col" className="col-num">
                        Risk
                      </th>
                      <th scope="col" style={{ width: 44 }}>
                        <span className="sr-only">Open</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {scans.map((s) => {
                      const c = countBySeverity(s.findings);
                      return (
                        <tr key={s.id} className="data-row">
                          <td className="max-w-[280px]">
                            <Link
                              href={`/scan/${s.id}`}
                              className="flex min-w-0 items-center gap-2 font-medium hover:underline"
                            >
                              <span className="truncate">{s.sourceName}</span>
                            </Link>
                          </td>
                          <td className="num-mono whitespace-nowrap text-[11.5px] text-mist">
                            {s.createdAt
                              .toISOString()
                              .slice(0, 16)
                              .replace("T", " ")}
                          </td>
                          <td className="font-mono text-[11.5px] text-mist">
                            {s.status}
                          </td>
                          <td>
                            <span className="flex items-center gap-2">
                              {SEV_ORDER.filter((sev) => (c[sev] ?? 0) > 0).map(
                                (sev) => (
                                  <span
                                    key={sev}
                                    className="flex items-center gap-1"
                                  >
                                    <span
                                      className="h-2 w-2 rounded-[2px]"
                                      style={{ background: SEV_COLOR[sev] }}
                                      aria-hidden="true"
                                    />
                                    <span className="num-mono text-[11.5px]">
                                      {c[sev]}
                                    </span>
                                    <span className="sr-only">{sev}</span>
                                  </span>
                                ),
                              )}
                              {s.findings.length === 0 && (
                                <span className="font-mono text-[11.5px] text-mist">
                                  —
                                </span>
                              )}
                            </span>
                          </td>
                          <td className="col-num">
                            {s.riskScore != null ? (
                              <span
                                className="font-semibold"
                                style={{ color: riskColor(s.riskScore) }}
                              >
                                {s.riskScore}
                              </span>
                            ) : (
                              <span className="text-mist">—</span>
                            )}
                          </td>
                          <td>
                            <Link
                              href={`/scan/${s.id}`}
                              className="grid h-6 w-6 place-items-center rounded-[3px] border border-line text-mist transition-colors hover:border-fog hover:text-fog"
                              aria-label={`Open report for ${s.sourceName}`}
                            >
                              <Icon name="arrow-right" size={12} />
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Panel>
          </>
        )}

        {/* Trial footer — the paywall's context, kept low-key on the dashboard.
            Suppressed entirely while the paywall is disabled. */}
        {PAYWALL_ENABLED && left === 0 && (
          <Panel label="free scans used">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="font-mono text-[11.5px] text-mist">
                You&apos;ve used all {FREE_SCAN_LIMIT} free scans. Paid tiers
                with continuous monitoring are next.
              </p>
              <Link href="/scan/new" className="btn btn-ghost">
                Join the waitlist
              </Link>
            </div>
          </Panel>
        )}
      </div>
    </main>
  );
}
