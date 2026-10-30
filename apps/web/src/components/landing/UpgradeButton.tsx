"use client";

import Link from "next/link";
import { SignInButton, useAuth } from "@clerk/nextjs";
import { useEffect, useState } from "react";
import type { BillingInterval } from "@/lib/pricing";

/**
 * The Pro card's action.
 *
 * Signed out, it routes through Clerk first — the checkout endpoint needs an
 * account to attach the subscription to, and the redirect comes back to this
 * pricing section. Signed in, it asks the server for a Dodo checkout URL for
 * the selected interval and hands the browser to Dodo; no payment UI runs in
 * this document.
 *
 * The plan is read after mount rather than during the render: the landing is
 * prerendered, and asking the server about this visitor would make it dynamic.
 *
 * Speed rule: the button is never a dead placeholder while state resolves.
 * The plan read (and Clerk's JS boot) can easily take a second on a cold day;
 * a disabled button in that window reads as "broken — try clicking again".
 * So the button is active from the first paint and corrects itself later:
 * a subscriber who clicks before the plan read lands gets the route's 409
 * "already Pro" redirect to the dashboard, and a signed-out click gets 401
 * and is routed to sign-in with the page carried along.
 */
export default function UpgradeButton({ interval }: { interval: BillingInterval }) {
  const { isLoaded, isSignedIn } = useAuth();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPro, setIsPro] = useState<boolean | null>(null);
  const label = interval === "year" ? "Upgrade — annual" : "Upgrade to Pro";

  useEffect(() => {
    if (!isLoaded || !isSignedIn) return;
    let cancelled = false;
    fetch("/api/billing/plan")
      .then((res) => res.json())
      .then((data: { isPro?: boolean }) => {
        if (!cancelled) setIsPro(Boolean(data.isPro));
      })
      .catch(() => {
        if (!cancelled) setIsPro(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isLoaded, isSignedIn]);

  if (isPro) {
    return (
      <Link href="/dashboard" className="lf-btn lf-btn-outline w-full">
        Current plan — manage billing
      </Link>
    );
  }

  async function startCheckout() {
    setPending(true);
    setError(null);
    try {
      // One random id per press, carried to the server and onward as the
      // checkout-mint idempotency key: a retry of this exact request replays
      // the same checkout instead of minting a second session for one click.
      const requestId =
        typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ interval, requestId }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        url?: string;
        message?: string;
      };
      if (res.status === 409) {
        window.location.assign(data.url ?? "/dashboard");
        return;
      }
      // Locked: a payment for this account is already charging (almost always
      // this same visitor mid-3-D Secure in another tab). Staying on the page
      // with a clear message beats a redirect while their other tab pays.
      if (res.status === 423) {
        setError(data.message ?? "A payment is already in progress.");
        setPending(false);
        return;
      }
      // The endpoint owns account identity; an unauthenticated call means the
      // visitor is actually signed out (Clerk state had not resolved yet).
      // Route them to sign-in and bring them straight back here.
      if (res.status === 401) {
        const here = `${window.location.pathname}${window.location.hash}`;
        window.location.assign(`/sign-in?redirect_url=${encodeURIComponent(here)}`);
        return;
      }
      if (!res.ok || !data.url) {
        setError(data.message ?? "Could not start checkout. Try again.");
        setPending(false);
        return;
      }
      // Hosted checkout: leave the page. Keep the pending state so a slow
      // navigation cannot be double-clicked into a second session.
      window.location.assign(data.url);
    } catch {
      setError("Could not reach the payment service. Try again.");
      setPending(false);
    }
  }

  if (isLoaded && !isSignedIn) {
    return (
      <SignInButton forceRedirectUrl="/#pricing">
        <span className="lf-btn lf-btn-dark w-full cursor-pointer">
          {label}
        </span>
      </SignInButton>
    );
  }

  return (
    <div>
      <button
        type="button"
        onClick={() => {
          // Clerk has not finished booting — the click cannot be served yet,
          // but this window is under a second in production. Never left
          // disabled long enough to read as broken.
          if (!isLoaded) return;
          startCheckout();
        }}
        disabled={pending}
        className="lf-btn lf-btn-dark w-full disabled:cursor-wait disabled:opacity-70"
      >
        {pending ? "Opening checkout…" : label}
      </button>
      {error && (
        <p className="mt-2 text-[12.5px] leading-relaxed text-[#B3261E]" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
