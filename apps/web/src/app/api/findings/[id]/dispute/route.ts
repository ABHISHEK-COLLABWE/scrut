import { NextResponse } from "next/server";
import { z } from "zod";
import { disputeFinding } from "@/lib/scans";
import { getVisitorId } from "@/lib/visitor";
import { clientIp, rateLimit, tooMany } from "@/lib/rate-limit";

export const runtime = "nodejs";

const BodySchema = z.object({
  reason: z.string().trim().min(3).max(1000),
});

/**
 * A dispute is training signal: "this finding was wrong, and here is why" is
 * exactly the data that teaches the model to stop reporting false positives,
 * so it is stored rather than dropped after being displayed.
 */
export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;

  const visitorId = await getVisitorId();
  if (!visitorId) {
    return NextResponse.json(
      { error: "Your session cookie is missing. Reload the page and try again." },
      { status: 409 }
    );
  }

  const rl = rateLimit(`dispute:${visitorId}:${clientIp(req)}`, 30, 60 * 60 * 1000);
  if (!rl.ok) return tooMany(rl.retryAfterSec, "Too many disputes submitted. Try again later.");

  // Never trust the body shape: the reason is rendered back in the UI.
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
  }
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Tell us why in a few words." }, { status: 400 });
  }

  // Ownership is part of the write, so a finding belonging to someone else
  // updates nothing (404) instead of writing into their report.
  const ok = await disputeFinding({
    findingId: id,
    reason: parsed.data.reason,
    ownerId: visitorId,
  });
  if (!ok) return NextResponse.json({ error: "not found" }, { status: 404 });

  return NextResponse.json({ ok: true, findingId: id, reason: parsed.data.reason });
}
