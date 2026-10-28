"use client";

import { useState } from "react";

/**
 * Opens Dodo's customer portal: cards, invoices, cancellation.
 *
 * The server resolves the customer id from the signed-in account, so this
 * component sends no identifier at all — it can only ever open the caller's
 * own billing page.
 */
export default function ManageBillingButton() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function openPortal() {
    setPending(true);
    setError(null);
    try {
      const res = await fetch("/api/billing/portal", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as {
        url?: string;
        message?: string;
      };
      if (!res.ok || !data.url) {
        setError(data.message ?? "Could not open billing.");
        setPending(false);
        return;
      }
      window.location.assign(data.url);
    } catch {
      setError("Could not reach the billing service.");
      setPending(false);
    }
  }

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={openPortal}
        disabled={pending}
        className="w-full rounded-lg border border-[#E3E3DE] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#4B4B47] transition-colors hover:border-[#C9C9C3] hover:text-[#18181B] disabled:cursor-wait disabled:opacity-60"
      >
        {pending ? "Opening…" : "Manage billing"}
      </button>
      {error && (
        <p className="mt-1.5 text-[10.5px] leading-relaxed text-[#B3261E]" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
