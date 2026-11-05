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
