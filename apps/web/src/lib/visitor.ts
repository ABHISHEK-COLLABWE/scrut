import { cookies } from "next/headers";

/**
 * Anonymous visitor identity.
 *
 * The product has no sign-in: you paste a project and it gets scanned. Nothing
 * is free, though — a report contains the user's file paths, attack paths and
 * (for secret findings) where their credentials live. Scan ids are short and
 * guessable, so every read is scoped to the browser that started the scan.
 *
 * The id lives in an httpOnly cookie set by middleware, which also mirrors it
 * onto the current request so the very first page render already has one.
 */
export const VISITOR_COOKIE = "lg_visitor";
export const VISITOR_COOKIE_MAX_AGE = 60 * 60 * 24 * 365; // 1 year

export function newVisitorId(): string {
  return crypto.randomUUID();
}

/** The id for this request, or null if the browser has none yet. */
export async function getVisitorId(): Promise<string | null> {
  const jar = await cookies();
  const value = jar.get(VISITOR_COOKIE)?.value;
  return value && value.length >= 16 ? value : null;
}

/** True when `ownerId` belongs to this visitor. Never trusts a client-sent id. */
export function ownsResource(ownerId: string | null | undefined, visitorId: string | null): boolean {
  if (!visitorId || !ownerId) return false;
  return ownerId === visitorId;
}
