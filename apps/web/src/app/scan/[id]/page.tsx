import Link from "next/link";
import { redirect } from "next/navigation";
import { getScan } from "@/lib/scans";
import { getVisitorId, ownsResource } from "@/lib/visitor";
import Nav from "@/components/Nav";
import ReportView from "@/components/ReportView";
import Icon from "@/components/Icon";

export const dynamic = "force-dynamic";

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

export default async function ScanPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // No sign-in, but the report is still private to the browser that ran the
  // scan: it contains file paths, attack paths and secret locations. Someone
  // else's scan id gets a redirect to their own dashboard, not the report.
  const visitorId = await getVisitorId();
  const scan = await getScan(id);
  if (!scan || !ownsResource(scan.ownerId, visitorId)) redirect("/dashboard");

  return (
    <main className="min-h-screen">
      <Nav />
      <div className="mx-auto max-w-[1180px] px-4 py-5">
        {/* Breadcrumb: the only chrome above the report, so the report itself
            starts as high on the page as possible. */}
        <nav className="mb-3 flex items-center gap-2 font-mono text-[11px] text-mist" aria-label="Breadcrumb">
          <Link href="/dashboard" className="hover:text-fog">
            dashboard
          </Link>
          <Icon name="arrow-right" size={11} />
          <span className="text-fog">{scan.sourceName}</span>
          <span className="ml-auto">
            scan {scan.id.slice(-6)} · {scan.createdAt.toISOString().slice(0, 16).replace("T", " ")} UTC
          </span>
        </nav>

        <ReportView
          scanId={scan.id}
          sourceName={scan.sourceName}
          initialStatus={scan.status}
          initialRiskScore={scan.riskScore}
          initialSummary={scan.verdictSummary}
          initialError={scan.error}
          initialPanel={panelOf(scan.stats)}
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
      </div>
    </main>
  );
}
