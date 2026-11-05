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
import { data } from "@vibesec/db";
import { isProRow, type BillingSummary } from "./billing";

export type { BillingSummary };

export async function getOwnerId(): Promise<string | null> {
  const { userId } = await auth();
  return userId ?? null;
}

/**
 * True when this account holds Pro.
 *
 * Clerk is the identity provider, not the billing provider: Dodo's webhook
 * mirrors the subscription onto the User row, and this reads it. The row check
 * also re-evaluates the period end, so a cancelled subscription stops being
 * Pro when its paid month runs out even if the expiry webhook is delayed.
 */
export async function isProUser(clerkId: string): Promise<boolean> {
  const row = await data.users.getByClerk(clerkId);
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
 * Everything the dashboard rail needs about the account: the display identity,
 * the live-URL entitlement, and the billing card's state.
 *
 * One `currentUser()` and one User row read feed all three. They used to be
 * three helpers that each repeated both lookups, and all three ran on the
 * dashboard's critical path.
 */
export async function getDashboardContext(): Promise<{
  viewer: { firstName: string | null; email: string | null; imageUrl: string | null } | null;
  liveUrlScans: boolean;
  billing: BillingSummary | null;
}> {
  const [user, row] = await Promise.all([
    currentUser(),
    getOwnerId().then((id) => (id ? data.users.getByClerk(id) : null)),
  ]);
  if (!user) {
    return { viewer: null, liveUrlScans: false, billing: null };
  }
  return {
    viewer: {
      firstName: user.firstName ?? null,
      email: user.primaryEmailAddress?.emailAddress ?? null,
      imageUrl: user.imageUrl ?? null,
    },
    liveUrlScans: row ? isProRow(row) : false,
    billing: row
      ? {
          isPro: isProRow(row),
          // The portal is keyed by Dodo's customer id, written when the first
          // checkout's webhook lands. Until then there is no subscription to manage.
          canManage: Boolean(row.dodoCustomerId && row.dodoSubscriptionId),
          renewsAt: row.planRenewsAt?.getTime() ?? null,
          cancelled: row.planStatus === "cancelled",
        }
      : { isPro: false, canManage: false, renewsAt: null, cancelled: false },
  };
}

/**
 * Mirror the Clerk identity into the local User table.
 *
 * Clerk owns the credential; this row is what local queries join against
 * without a Clerk round trip (the paywall's plan gate, admin checks, and the
 * Scan.ownerId foreign key, which fails on inserts when the row is missing).
 * Called where rows are written — starting a scan — so the table fills itself
 * without a webhook.
 *
 * Only a missing row needs Clerk: checking for it is one indexed read, while
 * `currentUser()` is a Backend API round trip that every upload was paying.
 * Profile drift lands through `refreshUserProfile` after the response instead.
 */
export async function ensureUser(): Promise<void> {
  const { userId } = await auth();
  if (!userId) return;
  if (await data.users.getByClerk(userId)) return;
  await refreshUserProfile();
}

/** Pull the Clerk profile onto the User row. */
export async function refreshUserProfile(): Promise<void> {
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
  await data.users.ensure({
    clerkId: user.id,
    email,
    firstName: profile.firstName,
    lastName: profile.lastName,
    name: profile.name,
    imageUrl: profile.imageUrl,
    emailVerifiedAt: verified ? new Date() : null,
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
