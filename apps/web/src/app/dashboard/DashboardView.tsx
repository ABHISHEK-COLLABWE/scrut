import Icon from "@/components/Icon";
import type { ScanRecord } from "@/lib/scans";
import type { BillingSummary } from "@/lib/billing";
import { PAYWALL_ENABLED, scanAllowanceInfo, startOfUtcDay, startOfUtcMonth } from "@/lib/trials";
import FindingsExplorer from "@/components/FindingsExplorer";
import LiveScanGraph from "@/components/LiveScanGraph";
import ScanDisclaimer from "@/components/ScanDisclaimer";
import { DashboardSidebar, GREEN_SOFT } from "@/components/DashboardSidebar";
import { attackLabel, countByAttack, countBySeverity } from "@/components/chart-theme";
import DashboardUploader from "@/components/DashboardUploader";
import { compareFindings, remediationHeadline } from "@/lib/remediation";

/* ------------------------------------------------------------------------ */
/* The dashboard surface: light frame, left rail, the drop-your-.zip starter, */
/* four metric cards, and the findings table.                                */
/* Every number is read off the scan history it is handed — no stand-in       */
/* figures, which is why the fixture preview can screenshot this exact tree   */
/* and the capture cannot drift from the product.                             */
/* ------------------------------------------------------------------------ */

const GREEN_DARK = "#3E7D1F";
const RED_SOFT = "#FBE9E7";
const RED_TEXT = "#B3261E";
const NEUTRAL_SOFT = "#F1F1EF";
const NEUTRAL_TEXT = "#6B6B66";

export interface DashboardViewer {
  firstName: string | null;
  email: string | null;
  imageUrl: string | null;
}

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

export default function DashboardView(props: {
  scans: ScanRecord[];
  viewer: DashboardViewer | null;
  /** Server-owned instant, so the chart window and hydration agree. */
  nowMs: number;
  /**
   * Completed scans already spent this UTC month. Omitted in the product,
   * where the view derives it from the history; the fixture preview pins it to
   * 0 so the capture never shows an allowance notice.
   */
  scansThisMonth?: number;
  /**
   * Whether the rail renders the plan/allowance notice. Off in the auth-free
   * fixture preview, which has no account and no subscription.
   */
  showAllowance?: boolean;
  /**
   * Whether the account's Dodo subscription includes live URL scans. Passed
   * down to lock the URL row before the request is even attempted; the API
   * enforces the same database check.
   */
  liveUrlScans: boolean;
  /**
   * Plan state for the rail's billing card. Omitted by the fixture preview,
   * which has no account.
   */
  billing?: BillingSummary | null;
  /**
   * Free-trial state: active for 7 days from the first signed-in touch, with 2
   * scans per UTC day (repo, single file or live URL share the allowance).
   * Omitted by the fixture preview.
   */
  trial?: { active: boolean; endsAt: number | null } | null;
  /**
   * Whether findings can be deleted. Off in the auth-free fixture preview,
   * whose rows do not exist in the database.
   */
  canDelete?: boolean;
}) {
  const { scans, viewer, nowMs } = props;
  const completed = scans.filter((s) => s.status === "done");
  const allFindings = completed.flatMap((s) => s.findings);
  const sevCounts = countBySeverity(allFindings);

  // The allowance is a per-month window for Pro (scans completed since the
  // 1st, UTC) and a per-day window for the free trial (any scan kind completed
  // since 00:00 UTC — repo, single file and live URL all share the 2 slots).
  const trial = props.trial ?? null;
  const monthStart = startOfUtcMonth(nowMs).getTime();
  const dayStart = startOfUtcDay(nowMs).getTime();
  const scansThisMonth =
    props.scansThisMonth ??
    completed.filter((s) => s.createdAt.getTime() >= monthStart).length;
  const scansToday = completed.filter(
    (s) => s.createdAt.getTime() >= dayStart
  ).length;
  const allowance = scanAllowanceInfo(
    trial?.active ? scansToday : scansThisMonth,
    Boolean(props.billing?.isPro),
    trial
  );
  // The 7-day trial is the only free window: once it ends without a purchase,
  // the scanning surface is locked until Pro is bought.
  const scanningLocked =
    PAYWALL_ENABLED &&
    props.showAllowance !== false &&
    !allowance.isPro &&
    !allowance.trialActive;

  // A scan that is still going: the live mind map takes the hero slot above
  // the metrics while it runs, then the route refresh swaps in its findings.
  // "uploading" belongs here too — a big archive spends minutes in transfer
  // BEFORE the row is queued, and the old query ignored that state entirely,
  // which is the dashboard reading as completely empty ("nothing saved")
  // while the upload was actually healthy and in flight.
  const active =
    scans.find((s) => s.status === "queued" || s.status === "running" || s.status === "uploading") ??
    null;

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
        viewer={viewer}
        allowance={props.showAllowance === false ? null : { ...allowance, paywallEnabled: PAYWALL_ENABLED }}
        billing={props.billing ?? null}
        canDelete={props.canDelete ?? false}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile-only compact brand bar — the rail is a desktop affordance. */}
        <div className="border-b border-[#E7E7E3] bg-white px-5 py-3 lg:hidden">
          <span className="text-[14px] font-semibold">Scrut</span>
        </div>

        <div className="mx-auto w-full max-w-[1400px] flex-1 px-6 py-5">
          {/* Header — the mock's title row; the dropzone below is the starter. */}
          <div className="mb-4">
            <h1 className="text-[20px] font-semibold tracking-[-0.02em]">Security Posture</h1>
          </div>

          {/* The run starters live on the page itself: a .zip upload, a live
              URL and a single-file check. Locked after the trial until Pro. */}
          <DashboardUploader
            liveUrlScans={props.liveUrlScans}
            locked={scanningLocked}
          />

          {/* The live scan holds the hero slot while a run is in flight. An
              archive still transferring gets its own honest card: the mind
              map subscribes to pipeline events that do not exist yet, and a
              graph idling at zero read as the scan vanishing. */}
          {active && active.status !== "uploading" && (
            <>
              <section
                className="mb-2 overflow-hidden rounded-xl border border-[#E7E7E3] bg-white shadow-[0_1px_2px_rgba(20,20,15,0.04)]"
                aria-label="Live scan"
              >
                <div className="h-[560px]">
                  <LiveScanGraph scanId={active.id} status={active.status} />
                </div>
              </section>
              {/* The live board and the caveat travel together: a running run
                  has not earned the right to be read as a verdict. */}
              {active.status !== "done" && active.status !== "failed" && (
                <ScanDisclaimer className="mb-4 px-1" />
              )}
            </>
          )}
          {active?.status === "uploading" && (
            <section
              className="mb-4 flex items-center gap-3 rounded-xl border border-[#E7E7E3] bg-white px-5 py-4 shadow-[0_1px_2px_rgba(20,20,15,0.04)]"
              aria-label="Upload in progress"
            >
              <span
                className="grid h-8 w-8 shrink-0 place-items-center rounded-lg"
                style={{ background: GREEN_SOFT }}
              >
                <Icon name="folder" size={15} />
              </span>
              <div className="min-w-0">
                <p className="text-[13px] font-medium">Uploading {active.sourceName}…</p>
                <p className="mt-0.5 text-[12px] leading-relaxed text-[#6B6B66]">
                  The scan starts — and the live map appears here — as soon as the transfer completes.
                </p>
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

          {/* Findings — the payload, and the example's data-table slot. The
              table runs with the page instead of inside its own capped scroll
              box: a fixed height cut the list at the card's bottom edge and
              put the rest behind a nested scrollbar, which read as the
              dashboard ending mid-table. */}
          <section
            id="findings"
            className="ref-card flex min-w-0 flex-col rounded-xl px-5 py-4"
          >
            <FindingsExplorer
              deletable={props.canDelete ?? false}
              deleteAll={props.canDelete ?? false}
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
