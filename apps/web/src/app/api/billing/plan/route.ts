import { NextResponse } from "next/server";
import { hasProPlan } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Whether the caller already pays, for the landing's Pro card.
 *
 * The landing is prerendered, so the plan cannot be read while it renders —
 * this is the client-side read that replaces it. Booleans only; the billing
 * summary (renewal date, cancellation, portal availability) stays in the
 * dashboard. Never cached: the answer is per-visitor.
 */
export async function GET() {
  return NextResponse.json(
    { isPro: await hasProPlan() },
    { headers: { "Cache-Control": "no-store" } }
  );
}
