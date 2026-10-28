import { NextResponse } from "next/server";
import { deleteAllFindings } from "@/lib/scans";
import { getOwnerId } from "@/lib/auth";
import { clientIp, rateLimit, tooMany } from "@/lib/rate-limit";

export const runtime = "nodejs";

/**
 * Delete every finding the signed-in owner has.
 *
 * Irreversible and account-wide, so it gets its own endpoint: the per-finding
 * route needs an id, and no loop of those should be able to express "everything
 * I own" by accident. Ownership lives in the WHERE clause (`scan.ownerId`), so
 * the worst a bad caller can do is clear their own empty list.
 *
 * The scans themselves survive — the dashboard's history and its metric
 * deltas still have rows to compare. Only the findings go.
 */
export async function DELETE(req: Request) {
  const ownerId = await getOwnerId();
  if (!ownerId) {
    return NextResponse.json({ error: "Sign in to delete your findings." }, { status: 401 });
  }

  // A destructive call that can be looped is a self-inflicted outage; this is
  // generous for a human clearing reports and stingy for a script.
  const rl = rateLimit(`finding-delete-all:${ownerId}:${clientIp(req)}`, 10, 60 * 60 * 1000);
  if (!rl.ok) return tooMany(rl.retryAfterSec, "Too many deletions. Try again later.");

  const deleted = await deleteAllFindings({ ownerId });
  return NextResponse.json({ ok: true, deleted });
}
