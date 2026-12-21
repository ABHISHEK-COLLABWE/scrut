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
import { data } from "@scrut/db";
import { isProRow, type BillingSummary } from "./billing";
import { PRO_SCANS_PER_MONTH, TRIAL_SCANS_PER_DAY } from "./pricing";
import {
  PAYWALL_ENABLED,
  isTrialActive,
  monthlyLimitBody,
  startOfUtcDay,
  startOfUtcMonth,
  trialDailyLimitBody,
  trialEndsAt,
  upgradeRequiredBody,
} from "./trials";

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

/** Pro and active trials may attack a live URL; locked accounts see the upgrade row. */
export async function hasLiveUrlScans(): Promise<boolean> {
  if (!PAYWALL_ENABLED) return true;
  const { userId } = await auth();
  if (!userId) return false;
  const row = await data.users.getByClerk(userId);
  if (!row) return false;
  return isProRow(row) || isTrialActive(row.trialStartedAt);
}

/**
 * What the account may scan right now.
 *
 *   - Pro: the monthly scan allowance (repo, single file or live URL).
 *   - Active 7-day trial: 2 scans per UTC day of any kind — repo archive,
 *     single file or live URL all share the same daily allowance.
 *   - Otherwise the app is locked and refused with the 402 body that explains
 *     why; purchasing Pro unlocks scanning again.
 *
 * One reader for every intake path (dashboard, chunked upload, live URL, CI)
 * so the trial and the paywall cannot drift between them.
 */
export type ScanAccess =
  | {
      ok: true;
      isPro: boolean;
      trialActive: boolean;
      trialEndsAt: number | null;
      since: Date;
      windowLimit: number;
      used: number;
      scansLeft: number;
    }
  | {
      ok: false;
      body: ReturnType<typeof upgradeRequiredBody>;
    }
  | {
      ok: false;
      body: ReturnType<typeof monthlyLimitBody> | ReturnType<typeof trialDailyLimitBody>;
    };

export async function getScanAccess(clerkId: string): Promise<ScanAccess> {
  if (!PAYWALL_ENABLED) {
    return {
      ok: true,
      isPro: true,
      trialActive: false,
      trialEndsAt: null,
      since: new Date(0),
      windowLimit: Number.MAX_SAFE_INTEGER,
      used: 0,
      scansLeft: Number.MAX_SAFE_INTEGER,
    };
  }
  const row = await data.users.getByClerk(clerkId);
  const now = Date.now();
  if (row && isProRow(row)) {
    const since = startOfUtcMonth(now);
    const used = await data.scans.countCompleted(clerkId, since);
    if (used >= PRO_SCANS_PER_MONTH) return { ok: false, body: monthlyLimitBody() };
    return {
      ok: true,
      isPro: true,
      trialActive: false,
      trialEndsAt: null,
      since,
      windowLimit: PRO_SCANS_PER_MONTH,
      used,
      scansLeft: Math.max(0, PRO_SCANS_PER_MONTH - used),
    };
  }
  if (row?.trialStartedAt && isTrialActive(row.trialStartedAt, now)) {
    const since = startOfUtcDay(now);
    const used = await data.scans.countCompleted(clerkId, since);
    if (used >= TRIAL_SCANS_PER_DAY) return { ok: false, body: trialDailyLimitBody() };
    return {
      ok: true,
      isPro: false,
      trialActive: true,
      trialEndsAt: trialEndsAt(row.trialStartedAt),
      since,
      windowLimit: TRIAL_SCANS_PER_DAY,
      used,
      scansLeft: Math.max(0, TRIAL_SCANS_PER_DAY - used),
    };
  }
  return { ok: false, body: upgradeRequiredBody() };
}

/**
 * Everything the dashboard rail needs about the account: the display identity,
 * the live-URL entitlement, and the billing card's state.
 *
 * The mirrored User row feeds all three in one indexed read. Clerk's
 * `currentUser()` is only the fallback for an account whose row has not been
 * written yet: it is the one Backend API round trip this page must not pay on
 * every render.
 */
export async function getDashboardContext(ownerId?: string | null): Promise<{
  viewer: { firstName: string | null; email: string | null; imageUrl: string | null } | null;
  liveUrlScans: boolean;
  billing: BillingSummary | null;
  trial: { active: boolean; endsAt: number | null };
}> {
  // The dashboard already has the owner from its own auth() check. Accepting it
  // avoids a second Clerk request-context lookup on the hottest signed-in page.
  const id = ownerId === undefined ? await getOwnerId() : ownerId;
  if (!id) {
    return { viewer: null, liveUrlScans: false, billing: null, trial: { active: false, endsAt: null } };
  }

  // The User row is a mirror of the Clerk profile, written by ensureUser() on
  // every write path. Reading it is one indexed Convex read (single-digit ms);
  // currentUser() is a Clerk Backend API round trip that measured 500–1000ms
  // from the app's own environment. The row is therefore the fast path, and
  // Clerk is only consulted for an account that has never written anything.
  const row = await data.users.getByClerk(id);
  if (row) {
    const pro = isProRow(row);
    const trialActive = !pro && isTrialActive(row.trialStartedAt);
    const trialEnd = trialEndsAt(row.trialStartedAt);
    return {
      viewer: {
        firstName: row.firstName ?? row.name?.split(" ")[0] ?? null,
        email: row.email,
        imageUrl: row.imageUrl,
      },
      // Live URL scans are part of the trial too: during the 7 days every
      // scan type shares the same 2-a-day allowance. After the trial the app
      // is locked until Pro is purchased.
      liveUrlScans: pro || trialActive,
      billing: {
        isPro: pro,
        // The portal is keyed by Dodo's customer id, written when the first
        // checkout's webhook lands. Until then there is no subscription to manage.
        canManage: Boolean(row.dodoCustomerId && row.dodoSubscriptionId),
        renewsAt: row.planRenewsAt?.getTime() ?? null,
        cancelled: row.planStatus === "cancelled",
      },
      trial: {
        active: trialActive,
        endsAt: pro ? null : trialEnd,
      },
    };
  }

  // First visit before any scan: the mirror has not been created yet. Keep the
  // dashboard honest for that one request rather than showing a blank identity.
  const user = await currentUser();
  if (!user) {
    return { viewer: null, liveUrlScans: false, billing: null, trial: { active: false, endsAt: null } };
  }
  return {
    viewer: {
      firstName: user.firstName ?? null,
      email: user.primaryEmailAddress?.emailAddress ?? null,
      imageUrl: user.imageUrl ?? null,
    },
    liveUrlScans: false,
    billing: { isPro: false, canManage: false, renewsAt: null, cancelled: false },
    trial: { active: false, endsAt: null },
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
  const row = await data.users.getByClerk(userId);
  // An existing row needs the ensure mutation only when it predates the free
  // trial: the mutation starts its 7-day clock on this first signed-in touch.
  // Pro rows and past subscribers never enter a trial; an active or ended
  // trial already has a clock, so the common case stays one indexed read.
  if (
    row &&
    (row.trialStartedAt != null || isProRow(row) || row.dodoSubscriptionId)
  ) {
    return;
  }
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
