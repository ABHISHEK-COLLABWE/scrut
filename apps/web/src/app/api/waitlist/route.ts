import { z } from "zod";
import { NextResponse } from "next/server";
import { prisma } from "@vibesec/db";
import { clientIp, rateLimit, tooMany } from "@/lib/rate-limit";

export const runtime = "nodejs";

const BodySchema = z.object({
  email: z.string().email().max(200),
  source: z.string().max(40).optional(),
});

export async function POST(req: Request) {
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
  // Wrap the write: a DB blip must not surface a raw 500 stack to the visitor.
  try {
    await prisma.waitlistEntry.upsert({
      where: { email: parsed.data.email.toLowerCase() },
      update: {},
      create: { email: parsed.data.email.toLowerCase(), source: parsed.data.source ?? "paywall" },
    });
  } catch {
    return NextResponse.json({ error: "Could not save that right now. Try again." }, { status: 503 });
  }
  return NextResponse.json({ ok: true });
}
