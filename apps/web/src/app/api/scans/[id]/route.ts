import { NextResponse } from "next/server";
import { deleteScan } from "@/lib/scans";
import { getOwnerId } from "@/lib/auth";
import { clientIp, rateLimit, tooMany } from "@/lib/rate-limit";

export const runtime = "nodejs";

/**
 * Delete one scan from the signed-in owner's history.
 *
 * Irreversible: the report, its findings, its events and the archived upload
 * all go with the row. The id comes from the URL, so ownership is enforced
 * inside the delete — someone else's scan deletes nothing and answers 404,
 * which reveals nothing about whether it exists.
 *
 * A running scan is a 409, not a delete: the worker is still appending events
 * to that id, and removing the parent turns its next write into a foreign-key
 * failure that surfaces as a broken scan rather than a deleted one.
 */
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const ownerId = await getOwnerId();
  if (!ownerId) {
    return NextResponse.json({ error: "Sign in to delete a scan." }, { status: 401 });
  }

  const rl = rateLimit(`scan-delete:${ownerId}:${clientIp(req)}`, 30, 60 * 60 * 1000);
  if (!rl.ok) return tooMany(rl.retryAfterSec, "Too many deletions. Try again later.");

  const result = await deleteScan({ scanId: id, ownerId });
  if (result === "running") {
    return NextResponse.json(
      { error: "That scan is still running. Delete it once it finishes." },
      { status: 409 }
    );
  }
  if (result === "missing") return NextResponse.json({ error: "not found" }, { status: 404 });

  return NextResponse.json({ ok: true, scanId: id });
}
