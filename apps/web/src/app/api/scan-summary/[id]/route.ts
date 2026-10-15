import { NextResponse } from "next/server";
import { getScan } from "@/lib/scans";
import { getVisitorId, ownsResource } from "@/lib/visitor";
import type { PresenceRecommendation } from "@/lib/presence";

export const dynamic = "force-dynamic";

/**
 * Which models reviewed this scan, read off the stored stats.
 *
 * Defensive about shape because `stats` is a JSON column written by an older
 * version of the pipeline for every scan that already exists.
 */
function panelOf(stats: unknown): string[] {
  const panel = (stats as { panel?: unknown } | null)?.panel;
  return Array.isArray(panel) ? panel.filter((m): m is string => typeof m === "string") : [];
}

function panelSizeOf(stats: unknown): number {
  const size = (stats as { panelSize?: unknown } | null)?.panelSize;
  return typeof size === "number" && size > 0 ? size : panelOf(stats).length;
}

/**
 * Presence recommendations off the stored stats, defensively shaped — scans
 * from before the presence audit existed carry no such key.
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

/** Polled by the report UI while a scan runs, and used to refresh after a dispute. */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  // Same ownership guard as the event stream — a report is the visitor's
  // private vulnerability data, not public content.
  const visitorId = await getVisitorId();
  const scan = await getScan(id);
  if (!scan || !ownsResource(scan.ownerId, visitorId)) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  return NextResponse.json({
    id: scan.id,
    status: scan.status,
    sourceName: scan.sourceName,
    sourceKind: scan.sourceKind,
    riskScore: scan.riskScore,
    verdictSummary: scan.verdictSummary,
    error: scan.error,
    createdAt: scan.createdAt.toISOString(),
    finishedAt: scan.finishedAt?.toISOString() ?? null,
    // The report renders these fields directly, so omitting any of them would
    // leave the client with findings it cannot display.
    findings: scan.findings.map((f) => ({
      id: f.id,
      severity: f.severity,
      title: f.title,
      whatIsWrong: f.whatIsWrong,
      whyItMatters: f.whyItMatters,
      howToFix: f.howToFix,
      attackType: f.attackType,
      cwe: f.cwe,
      path: f.path,
      lines: f.lines,
      source: f.source,
      confidence: f.confidence,
      reasoning: f.reasoning,
      exploitPath: f.exploitPath,
      remediation: f.remediation,
      // Cross-model agreement. Null/empty when the analyst ran offline, which the
      // UI must render as "not measured" rather than as "zero models agreed".
      models: f.models,
      corroboration: f.corroboration,
      disputed: f.disputed,
      disputeReason: f.disputeReason,
    })),
    panel: panelOf(scan.stats),
    panelSize: panelSizeOf(scan.stats),
    presence: presenceOf(scan.stats),
    stats: {
      total: scan.findings.length,
      critical: scan.findings.filter((f) => f.severity === "critical").length,
      high: scan.findings.filter((f) => f.severity === "high").length,
      medium: scan.findings.filter((f) => f.severity === "medium").length,
      low: scan.findings.filter((f) => f.severity === "low").length,
      info: scan.findings.filter((f) => f.severity === "info").length,
    },
  });
}
