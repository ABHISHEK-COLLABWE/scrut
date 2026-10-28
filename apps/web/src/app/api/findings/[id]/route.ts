import { NextResponse } from "next/server";
import { deleteFinding } from "@/lib/scans";
import { getOwnerId } from "@/lib/auth";
import { clientIp, rateLimit, tooMany } from "@/lib/rate-limit";

export const runtime = "nodejs";

/**
 * Delete one finding from the signed-in owner's report.
 *
 * The id comes from the URL, so ownership is enforced inside the delete
 * (`scan.ownerId`), not checked afterwards — someone else's finding deletes
 * zero rows and answers 404, which reveals nothing about whether it exists.
 */
export async function DELETE(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const ownerId = await getOwnerId();
  if (!ownerId) {
    return NextResponse.json({ error: "Sign in to delete a finding." }, { status: 401 });
  }

  const rl = rateLimit(`finding-delete:${ownerId}:${clientIp(req)}`, 60, 60 * 60 * 1000);
  if (!rl.ok) return tooMany(rl.retryAfterSec, "Too many deletions. Try again later.");

  const ok = await deleteFinding({ findingId: id, ownerId });
  if (!ok) return NextResponse.json({ error: "not found" }, { status: 404 });

  return NextResponse.json({ ok: true, findingId: id });
}
