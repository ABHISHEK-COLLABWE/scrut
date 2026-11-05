import { NextResponse } from "next/server";
import { data } from "@vibesec/db";
import { describeAnalystConfig } from "@vibesec/analyst";
import { describeBillingConfig } from "@/lib/billing";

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
 *
 * The AI view is *projected*, not echoed: `describeAnalystConfig` returns the
 * primary gateway's base URL, which is attack-map detail — it tells an
 * attacker exactly which LLM provider sits behind the app. The projection
 * keeps the documented contract (boolean, mode, public model ids) and drops
 * the host. Tests pin this: `health-redaction.test.ts` asserts the gateway
 * host never reaches the wire.
 */
export async function GET() {
  const started = performance.now();
  const dbOk = await data.health
    .ping()
    .then(() => true)
    .catch(() => false);
  const dbMs = Math.round(performance.now() - started);
  const analyst = describeAnalystConfig();
  return NextResponse.json(
    {
      ok: dbOk,
      dbMs,
      totalMs: Math.round(performance.now() - started),
      service: "web",
      time: new Date().toISOString(),
      ai: {
        mode: analyst.mode,
        configured: analyst.configured,
        // Defensive read: the analyst view can arrive partially shaped (the
        // health-config mock rides exactly such a shape), and a missing
        // provider must degrade to an omitted field, never a 500.
        keyPresent: analyst.provider?.keyPresent,
        panelSize: analyst.panelSize,
        panel: analyst.panel,
        chains: analyst.chains,
      },
      // Names, never secrets: whether money may be taken and whether the
      // events that grant the plan can be verified at all.
      billing: describeBillingConfig(),
    },
    { status: dbOk ? 200 : 503 }
  );
}
