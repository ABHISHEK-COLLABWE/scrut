import Link from "next/link";
import { auth } from "@clerk/nextjs/server";
import Icon from "@/components/Icon";
import { listScans, type ScanRecord } from "@/lib/scans";
import { getOwnerId } from "@/lib/auth";
import { FREE_SCAN_LIMIT, PAYWALL_ENABLED } from "@/lib/trials";
import FindingsExplorer from "@/components/FindingsExplorer";
import LiveScanGraph from "@/components/LiveScanGraph";
import {
  DashboardSidebar,
  GREEN_SOFT,
} from "@/components/DashboardSidebar";
import { attackLabel, countByAttack, countBySeverity } from "@/components/chart-theme";
import DashboardUploader from "@/components/DashboardUploader";
import AnomaliesChart, { type AnomalyPoint } from "@/components/AnomaliesChart";
import { compareFindings, remediationHeadline } from "@/lib/remediation";

export const dynamic = "force-dynamic";

/* ------------------------------------------------------------------------ */
/* The dashboard: light frame, left rail, the drop-your-.zip starter, four    */
/* metric cards, the threat-anomalies wave, and the findings table. Every    */
/* number is read off the complete-scan history — no stand-in figures.       */
/* ------------------------------------------------------------------------ */

const GREEN_DARK = "#3E7D1F";
const RED_SOFT = "#FBE9E7";
const RED_TEXT = "#B3261E";
const NEUTRAL_SOFT = "#F1F1EF";
const NEUTRAL_TEXT = "#6B6B66";

function filesOf(stats: unknown): number {
  if (!stats || typeof stats !== "object") return 0;
  const files = (stats as { files?: unknown }).files;
  return typeof files === "number" && Number.isFinite(files) ? files : 0;
}

/** Percent change between two scan readings; null when there is no earlier
    scan to compare against. */
function pctDelta(previous: number, current: number): number {
  if (previous === 0) return current === 0 ? 0 : 100;
  return Math.round(((current - previous) / previous) * 100);
}

/** The "Trending …" line under a metric number: same slot as the mock's
    headline, but the sentence is derived from the two readings, not
    hand-written. */
function deltaHeadline(delta: number | null, noun: string): string {
  if (delta === null) return `First ${noun} to compare from`;
  if (delta > 0) return `Up ${delta}% from the previous scan`;
  if (delta < 0) return `Down ${Math.abs(delta)}% from the previous scan`;
  return "Unchanged from the previous scan";
}

function MetricCard(props: {
  label: string;
  value: string | number;
  delta: number | null;
  /** Up is good news for this metric — recolours the chip honestly. */
  upIsGood: boolean;
  headline: string;
  caption: string;
}) {
  // A rising count can be welcome (coverage, fixes) or unwelcome (critical
  // findings) — the chip carries the traveller's colour, not the inevitability.
  // Zero movement is no signal: neutral, neither good nor bad.
  const good =
    props.delta === null || props.delta === 0
      ? null
      : props.upIsGood
        ? props.delta > 0
        : props.delta < 0;
  const chipBg = good === null ? NEUTRAL_SOFT : good ? GREEN_SOFT : RED_SOFT;
  const chipFg = good === null ? NEUTRAL_TEXT : good ? GREEN_DARK : RED_TEXT;
  const dir = props.delta === null ? "trend-flat" : props.delta > 0 ? "trend-up" : props.delta < 0 ? "trend-down" : "trend-flat";
  return (
    <div className="rounded-xl border border-[#E7E7E3] bg-white p-4 shadow-[0_1px_2px_rgba(20,20,15,0.04)]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] font-medium text-[#4B4B47]">{props.label}</span>
        {props.delta !== null && (
          <span
            className="inline-flex items-center gap-1 rounded-full px-2 py-[3px] text-[11px] font-semibold"
            style={{ background: chipBg, color: chipFg }}
          >
            <Icon name={dir} size={11} />
            {props.delta > 0 ? "+" : props.delta < 0 ? "−" : ""}
            {Math.abs(props.delta)}%
          </span>
        )}
      </div>
      <p className="mt-3 text-[27px] font-semibold leading-none tracking-[-0.02em] text-[#18181B]">
        {props.value}
      </p>
      <p className="mt-4 flex items-center gap-1.5 text-[12.5px] font-medium text-[#3B3B37]">
        {props.headline}
        <Icon name={dir} size={12} className="text-[#8A8A83]" />
      </p>
      <p className="mt-0.5 text-[12px] leading-relaxed text-[#8A8A83]">{props.caption}</p>
    </div>
  );
}

export default async function Dashboard() {
  // The dashboard is the signed-in surface: scans, findings and the paywall
  // counter all key on the visitor's identity. A signed-out request is
  // redirected to sign-in rather than shown an empty shell.
  await auth.protect();

  const ownerId = await getOwnerId();
  const scans: ScanRecord[] = ownerId ? await listScans(ownerId) : [];
  const completed = scans.filter((s) => s.status === "done");
  const allFindings = completed.flatMap((s) => s.findings);
  const sevCounts = countBySeverity(allFindings);

  // A scan that is still going: the live mind map takes the hero slot above
  // the metrics while it runs, then the route refresh swaps in its findings.
  const active = scans.find((s) => s.status === "queued" || s.status === "running") ?? null;

  // Newest-first: [0] is the latest run, [1] the one to compare against.
  const latest = completed[0] ?? null;
  const earlier = completed[1] ?? null;

  const critOf = (s: ScanRecord | null) =>
    s ? countBySeverity(s.findings).critical ?? 0 : 0;
  const pathsOf = (s: ScanRecord | null) =>
    s ? Object.keys(countByAttack(s.findings)).length : 0;
  const filesOfScan = (s: ScanRecord | null) => (s ? filesOf(s.stats) : 0);

  const latestAttack = latest ? countByAttack(latest.findings) : {};
  const exploitPaths = Object.keys(latestAttack).length;
  const attackCounts = countByAttack(allFindings);
  const pathsEver = Object.keys(attackCounts).length;

  const filesEver = completed.reduce((sum, s) => sum + filesOf(s.stats), 0);

  // One point per completed scan for the anomaly chart.
  const series: AnomalyPoint[] = completed
    .slice(0, 12)
    .map((s) => ({
      id: s.id,
      name: s.sourceName,
      at: (s.finishedAt ?? s.createdAt).getTime(),
      total: s.findings.length,
      severe: s.findings.filter((f) => f.severity === "critical" || f.severity === "high").length,
    }));

  // The server owns "now": the wave's window cutoff and hydration must read
  // the same instant — Date.now() inside the client component would compute
  // it twice, seconds apart, and a boundary-straddling point would trigger
  // React's "server HTML didn't match the client" regeneration.
  const nowMs = Date.now();

  // Compare only re-scans of the same project: diffing a different archive
  // or a URL scan against the last one would invent stability (or dire
  // regressions) out of unrelated files.
  const comparison =
    latest &&
    earlier &&
    latest.sourceName === earlier.sourceName &&
    latest.sourceKind === earlier.sourceKind
      ? compareFindings(earlier.findings, latest.findings)
      : null;
  const patchHeadline = comparison
    ? remediationHeadline(comparison) ?? "No change between the last two scans"
    : "Run a second scan on the same project";

  return (
    <main className="relative flex min-h-screen bg-[#FAFAF8] text-[#18181B]">
      <DashboardSidebar
        scans={scans.map((s) => ({
          id: s.id,
          name: s.sourceName,
          status: s.status,
          riskScore: s.riskScore,
        }))}
        paywallExhausted={PAYWALL_ENABLED && completed.length >= FREE_SCAN_LIMIT}
        freeLimit={FREE_SCAN_LIMIT}
        finishedCount={completed.length}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile-only compact brand bar — the rail is a desktop affordance. */}
        <div className="border-b border-[#E7E7E3] bg-white px-5 py-3 lg:hidden">
          <span className="text-[14px] font-semibold">Secura</span>
        </div>

        <div className="mx-auto w-full max-w-[1400px] flex-1 px-6 py-5">
          {/* Header — the mock's title row; the dropzone below is the starter. */}
          <div className="mb-4">
            <h1 className="text-[20px] font-semibold tracking-[-0.02em]">Security Posture</h1>
          </div>

          {/* The run starter lives on the page itself: one .zip, one button. */}
          <DashboardUploader />

          {/* The live scan holds the hero slot while a run is in flight. */}
          {active && (
            <section
              className="mb-4 overflow-hidden rounded-xl border border-[#E7E7E3] bg-white shadow-[0_1px_2px_rgba(20,20,15,0.04)]"
              aria-label="Live scan"
            >
              <div className="h-[560px]">
                <LiveScanGraph scanId={active.id} status={active.status} />
              </div>
            </section>
          )}

          {/* Four metric cards — every reading from the scan table. */}
          <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <MetricCard
              label="Critical Findings"
              value={critOf(latest)}
              delta={earlier ? pctDelta(critOf(earlier), critOf(latest)) : null}
              upIsGood={false}
              headline={deltaHeadline(earlier ? pctDelta(critOf(earlier), critOf(latest)) : null, "criticals")}
              caption={`${sevCounts.critical ?? 0} across all ${completed.length} scans`}
            />
            <MetricCard
              label="Exploit Paths"
              value={exploitPaths}
              delta={earlier ? pctDelta(pathsOf(earlier), pathsOf(latest)) : null}
              upIsGood={false}
              headline={deltaHeadline(earlier ? pctDelta(pathsOf(earlier), pathsOf(latest)) : null, "paths")}
              caption={`${pathsEver} attack techniques exercised overall`}
            />
            <MetricCard
              label="Files Analyzed"
              value={filesEver.toLocaleString("en-US")}
              delta={
                earlier && filesOfScan(earlier) > 0
                  ? pctDelta(filesOfScan(earlier), filesOfScan(latest))
                  : null
              }
              upIsGood
              headline={
                earlier && filesOfScan(earlier) > 0
                  ? deltaHeadline(pctDelta(filesOfScan(earlier), filesOfScan(latest)), "projects")
                  : "First project indexed"
              }
              caption={`Indexable sources across ${completed.length} ${
                completed.length === 1 ? "scan" : "scans"
              }`}
            />
            <MetricCard
              label="Patch Compliance"
              value={comparison?.resolvedPct != null ? `${comparison.resolvedPct}%` : "—"}
              delta={comparison?.resolvedPct ? comparison.resolvedPct : null}
              upIsGood
              headline={patchHeadline}
              caption={comparison ? "Since the previous scan of this project" : "Compare after a re-scan of the same project"}
            />
          </div>

          {/* Threat anomalies — the wave over real finished scans, range-
              tabbable, parked just above the findings. */}
          <div className="mb-4" id="anomalies">
            <AnomaliesChart series={series} nowMs={nowMs} />
          </div>

          {/* Findings — the payload, and the example's data-table slot. */}
          <section
            id="findings"
            className="ref-card flex min-w-0 flex-col rounded-xl px-5 py-4"
          >
            <div className="relative mt-1 min-h-0 max-h-[var(--findings-h)] overflow-y-auto">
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

          {/* Honest coverage line for the charts above: which techniques the
              attack pack actually exercised. */}
          {pathsEver > 0 && (
            <p className="mt-3 px-1 font-mono text-[10.5px] text-[#8A8A83]">
              Vectors run:{" "}
              {Object.keys(attackCounts)
                .map(attackLabel)
                .join(" · ")}
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
