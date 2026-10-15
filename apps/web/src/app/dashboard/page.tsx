import Link from "next/link";
import BrandMark from "@/components/BrandMark";
import { listScans } from "@/lib/scans";
import { getVisitorId } from "@/lib/visitor";
import { FREE_SCAN_LIMIT, PAYWALL_ENABLED } from "@/lib/trials";
import FindingsExplorer from "@/components/FindingsExplorer";
import { DeltaPill, StackedBars, TrendLine } from "@/components/DashboardCharts";
import LiveScanPanel from "@/components/LiveScanPanel";
import { SEV_ORDER } from "@/components/chart-theme";

export const dynamic = "force-dynamic";

/**
 * The dashboard: what the scans found, and the findings themselves.
 *
 * Four numbers, two charts, one table — nothing else. Each card states its own
 * window in the label, because the numbers are counted over different periods:
 * an unlabelled "Critical Vulnerabilities: 0" next to a table of critical
 * findings read as a contradiction, when the card was simply counting today.
 *
 * Deltas are hidden (not faked) when there is no prior period to compare with.
 */

const DAY = 86_400_000;

function dayStart(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/** Signed % change between two period sums; null when the base is empty. */
function pctDelta(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return ((current - previous) / previous) * 100;
}

function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null;
}

export default async function Dashboard() {
  const visitorId = await getVisitorId();
  const scans = visitorId ? await listScans(visitorId) : [];
  const completed = scans.filter((s) => s.status === "done");
  const allFindings = completed.flatMap((s) => s.findings);
  const left = Math.max(0, FREE_SCAN_LIMIT - completed.length);

  const now = Date.now();
  const today = dayStart(now);
  const inWindow = (t: number, days: number) => t > now - days * DAY && t <= now;

  // ---- Critical findings today vs yesterday.
  const critByDay = new Map<number, number>();
  for (const s of completed) {
    const n = s.findings.filter((f) => f.severity === "critical").length;
    if (n === 0) continue;
    const t = dayStart(s.createdAt.getTime());
    critByDay.set(t, (critByDay.get(t) ?? 0) + n);
  }
  const critToday = critByDay.get(today) ?? 0;
  const critDelta = pctDelta(critToday, critByDay.get(today - DAY) ?? 0);

  // ---- Findings in the last 7 days vs the 7 before.
  const findingsByScan = completed.map((s) => ({ t: s.createdAt.getTime(), n: s.findings.length }));
  const findings7 = findingsByScan.filter((x) => inWindow(x.t, 7)).reduce((s, x) => s + x.n, 0);
  const findingsPrev7 = findingsByScan
    .filter((x) => inWindow(x.t, 14) && !inWindow(x.t, 7))
    .reduce((s, x) => s + x.n, 0);
  const findingsDelta = pctDelta(findings7, findingsPrev7);

  // ---- Mean scan duration, last 7 days vs the 7 before. Real units: the
  // pipeline runs in minutes, so the card shows minutes, not invented days.
  const durations = (to: number) =>
    completed
      .filter((s) => s.startedAt && s.finishedAt)
      .filter((s) => {
        const t = s.finishedAt!.getTime();
        return t > to - 7 * DAY && t <= to;
      })
      .map((s) => (s.finishedAt!.getTime() - s.startedAt!.getTime()) / 60_000)
      .filter((m) => m > 0 && m < 24 * 60);
  const scanTime = mean(durations(now));
  const scanTimePrev = mean(durations(now - 7 * DAY));
  const scanTimeDelta =
    scanTime != null && scanTimePrev != null ? pctDelta(scanTime, scanTimePrev) : null;
  const scanTimeText =
    scanTime == null ? "—" : scanTime >= 60 ? `${(scanTime / 60).toFixed(1)}h` : `${scanTime.toFixed(1)}m`;

  // ---- Share of scans that came back contained (risk < 40), last 30 days.
  const finished = completed.filter((s) => s.riskScore != null);
  const containedRate = (to: number) => {
    const window_ = finished.filter((s) => {
      const t = s.createdAt.getTime();
      return t > to - 30 * DAY && t <= to;
    });
    if (window_.length === 0) return null;
    return (window_.filter((s) => (s.riskScore ?? 0) < 40).length / window_.length) * 100;
  };
  const compliance30 = containedRate(now);
  const compliancePrev30 = containedRate(now - 30 * DAY);
  const complianceDelta =
    compliance30 != null && compliancePrev30 != null ? compliance30 - compliancePrev30 : null;

  // ---- Findings per day by severity, last 10 days — the one trend chart.
  const sevByDay = new Map<string, number>();
  for (const s of completed) {
    const t = dayStart(s.createdAt.getTime());
    if (t < today - 9 * DAY) continue;
    for (const f of s.findings) {
      sevByDay.set(`${t}:${f.severity}`, (sevByDay.get(`${t}:${f.severity}`) ?? 0) + 1);
    }
  }
  const fmtDay = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
  const stackDays: Array<{ label: string } & Record<string, number | string>> = [];
  for (let i = 9; i >= 0; i--) {
    const t = today - i * DAY;
    const row: { label: string } & Record<string, number | string> = {
      label: fmtDay.format(new Date(t)),
    };
    for (const sev of SEV_ORDER) row[sev] = sevByDay.get(`${t}:${sev}`) ?? 0;
    stackDays.push(row);
  }
  const STACK_GREYS = ["#3A3A3A", "#5A5A5A", "#8A8A8A", "#B9B9B9", "#E6E6E6"];
  const stackKeys = SEV_ORDER.map((sev, i) => ({
    key: sev,
    label: sev,
    color: STACK_GREYS[i] ?? "#5A5A5A",
  }));

  // ---- Risk score of each of the last 7 scored runs. Unscored scans are
  // excluded rather than plotted as 0, which would fake a crash.
  const recentScans = finished.slice(0, 7).reverse();
  const trend = recentScans.map((s) => ({
    label: s.createdAt.toLocaleDateString("en-US", { weekday: "short" }),
    value: s.riskScore ?? 0,
    text: `${s.riskScore ?? 0}`,
  }));
  const trendDelta =
    trend.length >= 2 && trend[0] && trend[trend.length - 1]
      ? pctDelta(trend[trend.length - 1]!.value, trend[0]!.value)
      : null;

  const empty = scans.length === 0;

  // A scan that is still going. `listScans` returns every status, so the
  // dashboard can show the run instead of a chart of totals that excludes it:
  // during a scan the reader wants to see the scan. Only one can be in flight
  // per visitor in practice (the rate limit and the free allowance see to
  // that), and the newest is the one to show.
  const active = scans.find((s) => s.status === "queued" || s.status === "running") ?? null;

  const kpis = [
    {
      label: "Critical findings · today",
      value: String(critToday),
      delta: critDelta,
      good: "down" as const,
      note: "vs yesterday",
    },
    {
      label: "Findings · last 7 days",
      value: String(findings7),
      delta: findingsDelta,
      good: "down" as const,
      note: "vs prior 7 days",
    },
    {
      label: "Mean scan time · last 7 days",
      value: scanTimeText,
      delta: scanTimeDelta,
      good: "down" as const,
      note: "vs prior 7 days",
    },
    {
      label: "Scans contained · last 30 days",
      value: compliance30 == null ? "—" : `${Math.round(compliance30)}%`,
      delta: complianceDelta,
      good: "up" as const,
      note: "risk under 40",
    },
  ];

  return (
    <main className="ref-scope min-h-screen">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-[#0a0a0a]/92 backdrop-blur">
        <div className="mx-auto flex max-w-[1200px] items-center gap-3 px-5 py-3">
          <Link href="/" className="flex items-center gap-2" aria-label="Secura home">
            <BrandMark size={18} />
            <span className="text-[13.5px] font-semibold tracking-[0.16em] text-[#fcfcfc]">
              SECURA
            </span>
          </Link>
          <span className="text-[#3a3a3a]" aria-hidden="true">
            /
          </span>
          <span className="text-[13px] text-[#a1a1a1]">Dashboard</span>

          <div className="ml-auto flex items-center gap-2">
            <Link
              href="/scan/demo"
              className="hidden rounded-lg border border-white/10 px-3.5 py-1.5 text-[13px] text-[#a1a1a1] transition-colors hover:border-white/25 hover:text-[#fcfcfc] sm:block"
            >
              Live demo
            </Link>
            <Link
              href="/scan/new"
              className="rounded-lg bg-[#fcfcfc] px-3.5 py-1.5 text-[13px] font-semibold text-[#0a0a0a] transition-colors hover:bg-white/90"
            >
              New scan
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1200px] space-y-4 px-5 py-5">
        {empty ? (
          <section className="ref-card px-6 py-16 text-center">
            <h1 className="text-[20px] font-semibold">Run your first scan</h1>
            <p className="mx-auto mt-2 max-w-md text-[14px] text-[#a1a1a1]">
              Upload a .zip of your project, or run the demo to see a full report first.
            </p>
            <div className="mt-5 flex justify-center gap-2">
              <Link
                href="/scan/new"
                className="rounded-lg bg-[#fcfcfc] px-4 py-2 text-[13.5px] font-semibold text-[#0a0a0a] transition-colors hover:bg-white/90"
              >
                Upload a project
              </Link>
              <Link
                href="/scan/demo"
                className="rounded-lg border border-white/15 px-4 py-2 text-[13.5px] font-semibold text-[#fcfcfc] transition-colors hover:border-white/35"
              >
                Try the demo
              </Link>
            </div>
          </section>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {kpis.map((kpi) => (
                <section key={kpi.label} className="ref-card px-5 py-4">
                  <p className="text-[13px] text-[#a1a1a1]">{kpi.label}</p>
                  <p className="mt-1.5 text-[30px] font-semibold leading-none tracking-[-0.01em]">
                    {kpi.value}
                  </p>
                  <p className="mt-2.5 flex items-center gap-1.5 text-[12.5px] text-[#6e6e6e]">
                    {kpi.delta != null && <DeltaPill value={kpi.delta} good={kpi.good} />}
                    {kpi.note}
                  </p>
                </section>
              ))}
            </div>

            {/* The live scan takes the severity chart's exact place while a run
                is in flight — same width, same height — so the page does not
                restructure under the reader mid-scan, and the swap back is a
                content change, not a layout jump. Both children fill the cell;
                the height is pinned on the wrapper rather than on either card
                so neither can drift the slot. */}
            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
              <div className="min-w-0 lg:h-[var(--chart-h)]">
                {active ? (
                  <LiveScanPanel
                    scanId={active.id}
                    sourceName={active.sourceName}
                    status={active.status}
                    startedAt={active.startedAt?.toISOString().slice(11, 16)}
                    findingCount={active.findings.length}
                  />
                ) : (
                  <StackedBars
                    data={stackDays}
                    title="Findings by severity"
                    subtitle="Findings per day, last 10 days."
                    keys={stackKeys}
                  />
                )}
              </div>
              <TrendLine
                data={trend}
                title="Risk per scan"
                subtitle="Score of each of the last 7 scans."
                delta={trendDelta}
                deltaGood="down"
                valueSuffix="risk score 0–100"
              />
            </div>

            <section className="ref-card min-w-0 px-5 py-4">
              <h2 className="text-[17px] font-semibold tracking-[-0.01em]">Findings</h2>
              <p className="mt-1 text-[13.5px] text-[#a1a1a1]">
                {allFindings.length} across {completed.length}{" "}
                {completed.length === 1 ? "scan" : "scans"} — filter, sort, and copy a fix
                prompt for your AI.
              </p>
              <div className="mt-4 max-h-[var(--findings-h)] overflow-y-auto">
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
                    models: f.models,
                    corroboration: f.corroboration,
                    disputed: f.disputed,
                  }))}
                />
              </div>
            </section>

            {PAYWALL_ENABLED && left === 0 && (
              <section className="ref-card flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <p className="max-w-xl text-[13px] text-[#a1a1a1]">
                  You&apos;ve used all {FREE_SCAN_LIMIT} free scans.
                </p>
                <Link
                  href="/scan/new"
                  className="rounded-lg border border-white/15 px-4 py-2 text-[13px] font-semibold text-[#fcfcfc] transition-colors hover:border-white/35"
                >
                  Join the waitlist
                </Link>
              </section>
            )}
          </>
        )}
      </div>
    </main>
  );
}
