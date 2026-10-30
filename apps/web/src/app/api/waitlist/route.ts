import { z } from "zod";
import { NextResponse } from "next/server";
import { prisma } from "@vibesec/db";
import { clientIp, rateLimit, tooMany } from "@/lib/rate-limit";
import { arcjetGuard, arcjetSignupGuard } from "@/lib/arcjet";

export const runtime = "nodejs";

const BodySchema = z.object({
  email: z.string().email().max(200),
  source: z.string().max(40).optional(),
});

export async function POST(req: Request) {
  // Same edge rules as the scan endpoint: an unauthenticated public write is
  // the cheapest thing on the site to hammer, and the in-memory limiter below
  // resets on every cold start. Skipped (null) when ARCJET_KEY is unset.
  const blocked = await arcjetGuard(req);
  if (blocked) return blocked;

  // Unauthenticated write to the database — without a limit this is a free
  // table-flood, and each unique address burns a row.
  const rl = rateLimit(`waitlist:${clientIp(req)}`, 5, 60 * 60 * 1000);
  if (!rl.ok) return tooMany(rl.retryAfterSec, "You're on the list. Sit tight.");

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
  }
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Enter a valid email." }, { status: 400 });
  }
  // Signup-form protection on the validated email: disposable domains, dead
  // MX records, bots that dodged the edge guard, and its own 5/10m window —
  // fleet-wide, where the in-memory one above resets per instance.
  const signupBlocked = await arcjetSignupGuard(req, parsed.data.email);
  if (signupBlocked) return signupBlocked;
  // Wrap the write: a DB blip must not surface a raw 500 stack to the visitor.
  let position: number | null = null;
  try {
    const entry = await prisma.waitlistEntry.upsert({
      where: { email: parsed.data.email.toLowerCase() },
      update: {},
      create: { email: parsed.data.email.toLowerCase(), source: parsed.data.source ?? "paywall" },
    });
    // Their place in line: how many entries signed up at or before this one.
    // Returns the count, not the email, so the page can say "You're #N" without
    // exposing anyone else's address.
    position = await prisma.waitlistEntry.count({
      where: { createdAt: { lte: entry.createdAt } },
    });
  } catch {
    return NextResponse.json({ error: "Could not save that right now. Try again." }, { status: 503 });
  }
  return NextResponse.json({ ok: true, ...(position ? { position } : {}) });
}
