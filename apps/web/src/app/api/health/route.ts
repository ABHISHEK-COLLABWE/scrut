import { NextResponse } from "next/server";
import { prisma } from "@vibesec/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const dbOk = await prisma.$queryRaw`SELECT 1`.then(() => true).catch(() => false);
  return NextResponse.json(
    { ok: dbOk, service: "web", time: new Date().toISOString() },
    { status: dbOk ? 200 : 503 }
  );
}
