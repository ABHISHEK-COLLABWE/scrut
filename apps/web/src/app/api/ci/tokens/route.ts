import { NextResponse } from "next/server";
import { data } from "@scrut/db";
import { getOwnerId, hasProPlan } from "@/lib/auth";
import { upgradeRequiredBody } from "@/lib/trials";
import { mintCiToken } from "@/lib/ci-token";
import { rateLimit, tooMany } from "@/lib/rate-limit";

export const runtime = "nodejs";

/**
 * Manage CI tokens for the signed-in account.
 *
 * GET   → list the account's tokens (never the secret).
 * POST  → mint one. The raw token is in this response and nowhere else.
 * DELETE→ revoke one by id (owner-scoped in the mutation).
 *
 * Pro only: a CI token spends the same monthly allowance as the dashboard, so
 * handing one to an unpaid account would just be a slower 402.
 */
export async function GET() {
  const ownerId = await getOwnerId();
  if (!ownerId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const tokens = await data.tokens.listByOwner(ownerId);
  return NextResponse.json({
    ok: true,
    tokens: tokens.map((token) => ({
      id: token.id,
      name: token.name,
      prefix: token.prefix,
      createdAt: token.createdAt,
      revokedAt: token.revokedAt,
    })),
  });
}

export async function POST(req: Request) {
  const ownerId = await getOwnerId();
  if (!ownerId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!(await hasProPlan())) {
    return NextResponse.json(upgradeRequiredBody(), { status: 402 });
  }
  const rl = rateLimit(`ci-token:${ownerId}`, 10, 60 * 60 * 1000);
  if (!rl.ok) return tooMany(rl.retryAfterSec, "Too many token requests. Try again later.");

  const body = (await req.json().catch(() => null)) as { name?: unknown } | null;
  const name =
    typeof body?.name === "string" && body.name.trim()
      ? body.name.trim().slice(0, 60)
      : "GitHub Actions";

  if ((await data.tokens.countActive(ownerId)) >= 10) {
    return NextResponse.json(
      { error: "token_limit", message: "Revoke an old token first (10 active max)." },
      { status: 409 }
    );
  }

  const minted = mintCiToken();
  const { id } = await data.tokens.create({
    ownerId,
    name,
    prefix: minted.label,
    tokenHash: minted.hash,
  });

  return NextResponse.json({
    ok: true,
    id,
    name,
    prefix: minted.label,
    // The one and only time the secret is returned.
    token: minted.token,
  });
}

export async function DELETE(req: Request) {
  const ownerId = await getOwnerId();
  if (!ownerId) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const body = (await req.json().catch(() => null)) as { id?: unknown } | null;
  if (typeof body?.id !== "string" || !body.id) {
    return NextResponse.json({ error: "invalid_request" }, { status: 400 });
  }
  const revoked = await data.tokens.revoke(body.id, ownerId);
  return NextResponse.json({ ok: revoked });
}
