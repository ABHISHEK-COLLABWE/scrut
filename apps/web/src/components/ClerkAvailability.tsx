"use client";

import { Component, useEffect, useState, type ReactNode } from "react";
import { isClerkFailure } from "@/lib/clerk-availability";

/**
 * What happens when Clerk's runtime bundle never arrives.
 *
 * `clerk.browser.js` is fetched from Clerk's CDN at page load — it is not
 * bundled with the app — so a dropped connection leaves `window.Clerk`
 * undefined for the life of the page. The SDK swallows that failure: it logs
 * and returns, so nothing throws and nothing renders. Measured with the CDN
 * blocked: the landing paints normally with its account pills frozen in their
 * placeholder state, and /sign-in renders 47 characters of frame around an
 * empty box — no message, no error, nothing to retry.
 *
 * Three responses, each to a distinct failure shape: a boundary for the errors
 * Clerk does throw, a watchdog for the one it does not, and a card that says
 * what happened and keeps checking.
 */

/**
 * How long to wait before calling the bundle lost. Generous on purpose: on a
 * slow-but-working connection clerk-js is a ~1 MB fetch, and a false alarm on
 * the sign-in page is worse than a few extra seconds of the empty frame the
 * app has always shown while auth loads.
 */
const GRACE_MS = 6000;

const clerkArrived = (): boolean =>
  Boolean((window as unknown as { Clerk?: { loaded?: boolean } }).Clerk?.loaded);

/**
 * True when Clerk's bundle has not arrived within `graceMs`.
 *
 * Keeps polling after it flips: a bundle that lands late clears the state on
 * its own, so the retry UI is a wait message, not a dead end.
 */
export function useClerkLost(graceMs: number = GRACE_MS): boolean {
  const [lost, setLost] = useState(false);
  useEffect(() => {
    if (clerkArrived()) return;
    const started = Date.now();
    const tick = setInterval(() => {
      if (clerkArrived()) {
        clearInterval(tick);
        setLost(false);
      } else if (Date.now() - started > graceMs) {
        setLost(true);
      }
    }, 250);
    return () => clearInterval(tick);
  }, [graceMs]);
  return lost;
}

/** The screen a visitor sees when sign-in cannot load. */
export function ClerkUnavailableCard() {
  return (
    <div className="panel w-full max-w-[380px] p-6">
      <p className="kicker">Connection</p>
      <h1 className="mt-2 font-display text-[19px] font-semibold tracking-[-0.02em] text-[#0A0A0A]">
        RepoRadar couldn&apos;t reach sign-in
      </h1>
      <p className="mt-2 text-[14px] leading-relaxed text-[#52525B]">
        Your connection dropped while the sign-in service was loading. Nothing
        was lost — we keep checking, so this clears by itself as soon as it
        comes back.
      </p>
      <button
        type="button"
        className="btn btn-primary mt-4"
        onClick={() => window.location.reload()}
      >
        Try again now
      </button>
    </div>
  );
}

/**
 * Catches the render errors Clerk throws when its bundle is missing.
 *
 * The SDK only logs the load failure itself, but components that insist on a
 * live client fail at render — and with no boundary above `ClerkProvider`
 * that unmounts the whole page. Non-Clerk errors are rethrown from `render` so
 * they keep travelling to whatever boundary owns them.
 */
export class ClerkBoundary extends Component<
  { children: ReactNode },
  { error: unknown }
> {
  state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  render() {
    const { error } = this.state;
    if (error) {
      if (!isClerkFailure(error)) throw error;
      return (
        <div className="flex min-h-screen items-center justify-center px-6">
          <ClerkUnavailableCard />
        </div>
      );
    }
    return this.props.children;
  }
}

/**
 * Wraps a route whose entire content is a Clerk component.
 *
 * Those pages have nothing else to say when the bundle is missing, so the
 * watchdog substitutes the retry card rather than leaving an empty frame.
 */
export function ClerkReady({ children }: { children: ReactNode }) {
  const lost = useClerkLost();
  if (lost) return <ClerkUnavailableCard />;
  return <>{children}</>;
}
