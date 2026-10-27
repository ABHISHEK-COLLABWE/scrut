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

export async function getOwnerId(): Promise<string | null> {
  const { userId } = await auth();
  return userId ?? null;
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
