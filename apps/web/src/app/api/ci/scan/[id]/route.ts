import { NextResponse } from "next/server";
import { data } from "@scrut/db";
import { getScan } from "@/lib/scans";
import { bearerToken, hashCiToken } from "@/lib/ci-token";

export const runtime = "nodejs";

/**
 * CI poll: report one scan's progress and verdict.
 *
 *   GET /api/ci/scan/:id
 *   Authorization: Bearer scrut_ci_…
 *
 * The token's owner is the only account that can read the scan, so a leaked
 * scan id is not a leak of the report. Answer shape is stable for the GitHub
 * Action: `status`, `done`, `riskScore`, `failed`, `counts`, `findings`.
 */

const TERMINAL = new Set(["done", "failed"]);
const ORDER = ["critical", "high", "medium", "low", "info"] as const;

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const raw = bearerToken(req);
  if (!raw) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const token = await data.tokens.findByHash(hashCiToken(raw));
  if (!token || token.revokedAt) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const scan = await getScan(id);
  // Not-found and not-yours are the same answer: the id must not confirm that
  // somebody else's report exists.
  if (!scan || scan.ownerId !== token.ownerId) {
    return NextResponse.json({ error: "not_found" }, { status: 404 });
  }

  const counts: Record<string, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
  };
  for (const finding of scan.findings) {
    const sev = finding.severity.toLowerCase();
    counts[sev] = (counts[sev] ?? 0) + 1;
  }

  const done = TERMINAL.has(scan.status);
  const findings = scan.findings
    .slice()
    .sort(
      (a, b) =>
        Math.max(0, ORDER.indexOf(a.severity.toLowerCase() as never)) -
        Math.max(0, ORDER.indexOf(b.severity.toLowerCase() as never))
    )
    .slice(0, 200)
    .map((finding) => ({
      severity: finding.severity.toLowerCase(),
      title: finding.title,
      cwe: finding.cwe,
      path: finding.path,
      lines: finding.lines,
      whatIsWrong: finding.whatIsWrong,
      howToFix: finding.howToFix,
    }));

  return NextResponse.json({
    ok: true,
    scanId: scan.id,
    sourceName: scan.sourceName,
    status: scan.status,
    done,
    // A failed run is not a clean bill of health: the action must fail on it.
    failed: scan.status === "failed",
    error: scan.status === "failed" ? scan.error ?? "The scan failed." : null,
    riskScore: scan.riskScore,
    verdictSummary: scan.verdictSummary,
    counts,
    findingCount: scan.findings.length,
    findings,
    createdAt: scan.createdAt.toISOString(),
    finishedAt: scan.finishedAt?.toISOString() ?? null,
    reportUrl: `/scan/${scan.id}`,
  });
}
