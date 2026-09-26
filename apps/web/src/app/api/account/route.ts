import { NextResponse } from "next/server";
import { listScans, trialsLeftInfo } from "@/lib/scans";
import { getVisitorId } from "@/lib/visitor";
import { effectiveUploadMb } from "@/lib/upload-limit";

export const dynamic = "force-dynamic";

/**
 * Usage for this browser.
 *
 * There is no account to show: the page wants the scan history and how much of
 * the free allowance is left, and both are keyed to the anonymous visitor id.
 */
export async function GET() {
  const visitorId = await getVisitorId();
  if (!visitorId) return NextResponse.json({ error: "no session" }, { status: 409 });

  const [scans, trials] = await Promise.all([listScans(visitorId), trialsLeftInfo(visitorId)]);
  const completed = scans.filter((s) => s.status === "done").length;

  return NextResponse.json({
    scansUsed: completed,
    freeLimit: trials.limit,
    trialsLeft: trials.left,
    // The form uses this to decide whether the trial cap / paywall modal is in
    // force, mirroring what the server enforces on POST /api/scans.
    paywallEnabled: trials.paywallEnabled,
    // Surfaced so the upload form can state the real limit instead of a
    // hardcoded number that drifts from what the server enforces. The
    // effective value is min(configured, platform body cap): on Vercel a
    // larger MAX_UPLOAD_MB would just move failures into an infrastructure
    // reject the client cannot even read.
    maxUploadMb: effectiveUploadMb(
      process.env.MAX_UPLOAD_MB ? Number(process.env.MAX_UPLOAD_MB) : undefined,
      Boolean(process.env.VERCEL)
    ),
    scans: scans.map((s) => ({
      id: s.id,
      status: s.status,
      sourceName: s.sourceName,
      riskScore: s.riskScore,
      createdAt: s.createdAt,
      findingCount: s.findings.length,
    })),
  });
}
