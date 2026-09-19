import { NextResponse } from "next/server";
import { prisma } from "@vibesec/db";
import { describeAnalystConfig } from "@vibesec/analyst";

export const dynamic = "force-dynamic";

/**
 * Health, plus a read-only view of the AI layer's configuration.
 *
 * Reporting the analyst config here is deliberate: "is the AI actually running?"
 * is otherwise invisible from outside the process. A scan with no API key still
 * completes — it falls back to the offline heuristic analyst — so the product
 * looks healthy while the red team, blue team and judge have never once run.
 * That failure mode is silent by construction; this is the fix.
 *
 * No secrets are exposed (a boolean, a mode name, and public model ids), and no
 * model is called: this endpoint is polled by the keep-alive cron, so it must
 * stay free and fast.
 */
export async function GET() {
  const dbOk = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
  return NextResponse.json(
    {
      ok: dbOk,
      service: "web",
      time: new Date().toISOString(),
      ai: describeAnalystConfig(),
    },
    { status: dbOk ? 200 : 503 }
  );
}
