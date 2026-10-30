/**
 * The identity layer.
 *
 * Clerk is back: `getOwnerId` is the one seam every ownership decision flows
 * through. Signed-in visitors own their scans; a signed-out request owns
 * nothing (`ownsResource` fails closed on null), which is the safe default.
 * The heavy, unauthenticated-expensive paths are protected where they run:
 * starting a scan (`POST /api/scans`), the dashboard, and the sign-in-owned
 * mutations that read `ownerId` each refuse a null owner.
 */
import { auth, currentUser } from "@clerk/nextjs/server";
import { prisma } from "@vibesec/db";
import { isProRow, type BillingSummary } from "./billing";

export type { BillingSummary };

export async function getOwnerId(): Promise<string | null> {
  const { userId } = await auth();
  return userId ?? null;
}

/** The plan columns every gate reads. */
const PLAN_SELECT = {
  plan: true,
  planStatus: true,
  planRenewsAt: true,
} as const;

/**
 * True when this account holds Pro.
 *
 * Clerk is the identity provider, not the billing provider: Dodo's webhook
 * mirrors the subscription onto the User row, and this reads it. The row check
 * also re-evaluates the period end, so a cancelled subscription stops being
 * Pro when its paid month runs out even if the expiry webhook is delayed.
 */
export async function isProUser(clerkId: string): Promise<boolean> {
  const row = await prisma.user.findUnique({
    where: { clerkId },
    select: PLAN_SELECT,
  });
  return row ? isProRow(row) : false;
}

/** True when the signed-in account holds Pro. Never reads client input. */
export async function hasProPlan(): Promise<boolean> {
  const { userId } = await auth();
  if (!userId) return false;
  return isProUser(userId);
}

/** Pro skips the daily free-scan allowance. */
export async function hasUnlimitedScans(): Promise<boolean> {
  return hasProPlan();
}

/** Pro may attack a live URL; free accounts see the locked starter row. */
export async function hasLiveUrlScans(): Promise<boolean> {
  return hasProPlan();
}

/**
 * What the dashboard needs to render the billing card: whether Pro is on,
 * when the paid period ends, whether a cancellation is pending, and whether
 * the Dodo customer exists yet (no portal before the first checkout).
 */
export async function getBillingSummary(): Promise<BillingSummary | null> {
  const { userId } = await auth();
  if (!userId) return null;
  const row = await prisma.user.findUnique({
    where: { clerkId: userId },
    select: {
      ...PLAN_SELECT,
      dodoCustomerId: true,
      dodoSubscriptionId: true,
    },
  });
  if (!row) {
    return { isPro: false, canManage: false, renewsAt: null, cancelled: false };
  }
  return {
    isPro: isProRow(row),
    // The portal is keyed by Dodo's customer id, written when the first
    // checkout's webhook lands. Until then there is no subscription to manage.
    canManage: Boolean(row.dodoCustomerId && row.dodoSubscriptionId),
    renewsAt: row.planRenewsAt?.getTime() ?? null,
    cancelled: row.planStatus === "cancelled",
  };
}

/**
 * Mirror the Clerk identity into the local User table.
 *
 * Clerk owns the credential; this row is what local queries join against
 * without a Clerk round trip (the paywall's plan gate, admin checks, and the
 * Scan.ownerId foreign key, which fails on inserts when the row is missing).
 * Called where rows are written — starting a scan — so the table fills itself
 * without a webhook, and email/name changes sync on the next scan.
 */
export async function ensureUser(): Promise<void> {
  const user = await currentUser();
  if (!user) return;
  const email =
    user.primaryEmailAddress?.emailAddress ?? user.emailAddresses[0]?.emailAddress;
  // Clerk never hands out a signed-in user without an address; the guard keeps
  // a schema change on their side from 500-ing every scan.
  if (!email) return;
  const verified =
    user.emailAddresses.find(
      (e) => e.id === user.primaryEmailAddressId
    )?.verification?.status === "verified";
  const profile = {
    email,
    firstName: user.firstName,
    lastName: user.lastName,
    // The display name the schema adds: Clerk's own concatenation when it has
    // one, its parts joined otherwise, and null when the account has neither.
    name:
      user.fullName ??
      ([user.firstName, user.lastName].filter(Boolean).join(" ") || null),
    imageUrl: user.imageUrl,
    ...(verified ? { emailVerifiedAt: new Date() } : {}),
  };
  await prisma.user.upsert({
    where: { clerkId: user.id },
    update: profile,
    create: { clerkId: user.id, ...profile },
  });
}

/** True when `ownerId` belongs to the requesting identity. Never trusts client input. */
export function ownsResource(
  ownerId: string | null | undefined,
  userId: string | null | undefined
): boolean {
  if (!userId || !ownerId) return false;
  return ownerId === userId;
}

/**
 * Name, address and avatar for the dashboard's account spot. Null when signed
 * out — the rail falls back to its sign-in prompt rather than inventing a name.
 */
export async function getViewer(): Promise<{
  firstName: string | null;
  email: string | null;
  imageUrl: string | null;
} | null> {
  const user = await currentUser();
  if (!user) return null;
  return {
    firstName: user.firstName ?? null,
    email: user.primaryEmailAddress?.emailAddress ?? null,
    imageUrl: user.imageUrl ?? null,
  };
}
