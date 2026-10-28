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

  // Same label while the plan is unknown: a subscriber's card must not read
  // "Upgrade" for the round-trip it takes to learn they already pay.
  if (!isLoaded || (isSignedIn && isPro === null)) {
    return (
      <button type="button" className="lf-btn lf-btn-dark w-full" disabled>
        {label}
      </button>
    );
  }

  if (!isSignedIn) {
    return (
      <SignInButton forceRedirectUrl="/#pricing">
        <span className="lf-btn lf-btn-dark w-full cursor-pointer">
          {label}
        </span>
      </SignInButton>
    );
  }

  async function startCheckout() {
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/billing/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ interval }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        url?: string;
        message?: string;
      };
      if (res.status === 409) {
        window.location.assign(data.url ?? "/dashboard");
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

  return (
    <div>
      <button
        type="button"
        onClick={startCheckout}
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
