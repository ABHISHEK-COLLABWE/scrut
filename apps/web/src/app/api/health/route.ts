import { NextResponse } from "next/server";
import { data } from "@vibesec/db";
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
  const started = performance.now();
  const dbOk = await data.health
    .ping()
    .then(() => true)
    .catch(() => false);
  const dbMs = Math.round(performance.now() - started);
  return NextResponse.json(
    {
      ok: dbOk,
      dbMs,
      totalMs: Math.round(performance.now() - started),
      service: "web",
      time: new Date().toISOString(),
      ai: describeAnalystConfig(),
    },
    { status: dbOk ? 200 : 503 }
  );
}
