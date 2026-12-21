/**
 * Does this thrown value describe Clerk's runtime being unavailable?
 *
 * The boundary in `components/ClerkAvailability.tsx` claims these and
 * rethrows everything else: a boundary that also swallowed an unrelated render
 * error would disguise a real bug as a connection problem.
 *
 * Matched loosely on purpose. The SDK raises a `ClerkRuntimeError` with
 * `code: "failed_to_load_clerk_js"` for the bundle itself, and throws plain
 * errors ("Failed to hydrate latest Clerk JS", "…called before Clerk is
 * loaded") from the lazy proxies that stand in for the client it never got.
 */
export function isClerkFailure(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null;
  const text = `${e?.code ?? ""} ${e?.message ?? ""}`;
  return text.includes("clerk_js") || /clerk/i.test(text);
}

/**
 * Does this browser carry a Clerk session cookie?
 *
 * Used as a cheap pre-paint hint so the landing can swap the Sign Up pill for
 * the account island without flashing the signed-out control first, and so
 * clerk-js is only fetched for visitors who actually have a session. The
 * client-readable `__client_uat` is Clerk's own cross-tab signed-in marker
 * ("0" when signed out); `__session` is the server-verified session cookie.
 * A signed-out visitor has neither, so the landing stays Clerk-free for them.
 */
export function hasClerkSessionCookie(cookieHeader?: string): boolean {
  const cookies =
    cookieHeader ?? (typeof document !== "undefined" ? document.cookie : "");
  if (!cookies) return false;
  const uat = /(?:^|;\s*)__client_uat=([^;]*)/.exec(cookies)?.[1];
  if (uat && uat !== "0") return true;
  return /(?:^|;\s*)__session=[^;]/.test(cookies);
}
