"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { BillingInterval } from "@/lib/pricing";

/**
 * The Pro card's action.
 *
 * Deliberately Clerk-free. This button used to be the only reason the landing
 * booted clerk-js — roughly 357 KB of third-party auth JavaScript for a
 * control below the fold. The checkout endpoint already owns identity:
 *
 *   signed out -> POST returns 401, and the browser is sent to /sign-in with
 *                 the pricing anchor carried along
 *   signed in  -> POST returns the Dodo checkout URL
 *   already Pro-> POST returns 409 with the dashboard URL
 *
 * The plan read is lazy and intersection-gated: a visitor who never reaches
 * the pricing card never pays for it, and the button is active from the first
 * paint (the old placeholder-while-Clerk-boots state is gone).
 */
export default function UpgradeButton({ interval }: { interval: BillingInterval }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isPro, setIsPro] = useState<boolean | null>(null);
  const label = interval === "year" ? "Start your trial — annual" : "Start your trial";

  // Only ask the server about the plan when the card is about to be seen.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    if (typeof IntersectionObserver !== "function") {
      setNear(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNear(true);
          observer.disconnect();
        }
      },
      { rootMargin: "400px 0px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!near) return;
    let cancelled = false;
    fetch("/api/billing/plan")
      .then((res) => (res.ok ? res.json() : { isPro: false }))
      .then((data: { isPro?: boolean }) => {
        if (!cancelled) setIsPro(Boolean(data.isPro));
      })
      .catch(() => {
        if (!cancelled) setIsPro(false);
      });
    return () => {
      cancelled = true;
    };
  }, [near]);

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
      // visitor is signed out. Route them to sign-in and bring them straight
      // back to the pricing card.
      if (res.status === 401) {
        const here = `${window.location.pathname}${window.location.search}${window.location.hash}`;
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

  return (
    <div ref={rootRef}>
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
