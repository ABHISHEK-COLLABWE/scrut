import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getScan } from "@/lib/scans";
import { getOwnerId, ownsResource } from "@/lib/auth";
import ReportView from "@/components/ReportView";
import type { PresenceRecommendation } from "@/lib/presence";

export const dynamic = "force-dynamic";

// Someone's private report: never indexable, whichever owner it belongs to.
export const metadata: Metadata = {
  title: "Scan report — RepoRadar",
  robots: { index: false, follow: false },
};

function formatDuration(from: Date | null, to: Date | null): string | undefined {
  if (!from || !to) return undefined;
  const secs = Math.max(0, Math.round((to.getTime() - from.getTime()) / 1000));
  return `${Math.floor(secs / 60)}m ${String(secs % 60).padStart(2, "0")}s`;
}

/**
 * Which models reviewed this scan.
 *
 * Read defensively from the JSON stats column: every scan that already exists
 * was written before the panel was recorded, so a missing or malformed value
 * must render as "no panel" rather than throw on the report page.
 */
function panelOf(stats: unknown): string[] {
  const panel = (stats as { panel?: unknown } | null)?.panel;
  return Array.isArray(panel)
    ? panel.filter((m): m is string => typeof m === "string")
    : [];
}

/**
 * Presence recommendations (SEO / AEO / brand), read off the stored stats.
 * Defensive like panelOf: scans written before the presence audit existed
 * have no such key, and old reports must render without it, not throw.
 */
function presenceOf(stats: unknown): PresenceRecommendation[] {
  const recs = (stats as { presence?: { recommendations?: unknown } } | null)?.presence
    ?.recommendations;
  if (!Array.isArray(recs)) return [];
  return recs.filter(
    (r): r is PresenceRecommendation =>
      !!r &&
      typeof r === "object" &&
      typeof (r as PresenceRecommendation).title === "string" &&
      typeof (r as PresenceRecommendation).category === "string"
  );
}

export default async function ScanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // No sign-in, but the report is still private to the browser that ran the
  // scan: it contains file paths, attack paths and secret locations. Someone
  // else's scan id gets a redirect to their own dashboard, not the report.
  const ownerId = await getOwnerId();
  const scan = await getScan(id);
  if (!scan || !ownsResource(scan.ownerId, ownerId)) redirect("/dashboard");

  return (
    <main className="min-h-[100dvh]">
      {/* The chrome (and the ref-scope tokens) come from ReferenceShell inside
          ReportView, so the live board and the finished report share one frame. */}
      <ReportView
        scanId={scan.id}
        sourceName={scan.sourceName}
          initialStatus={scan.status}
          initialRiskScore={scan.riskScore}
          initialSummary={scan.verdictSummary}
          initialError={scan.error}
          initialPanel={panelOf(scan.stats)}
          initialPresence={presenceOf(scan.stats)}
          startedAt={scan.startedAt?.toISOString().slice(11, 16)}
          duration={formatDuration(scan.startedAt, scan.finishedAt)}
          initialFindings={scan.findings.map((f) => ({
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
    </main>
  );
}
