"use client";

import { useId, useState, type FormEvent } from "react";
import Icon from "@/components/Icon";
import TurnstileWidget from "./TurnstileWidget";

// Inlined at build time. Empty in local/dev until a widget exists; the server
// independently checks TURNSTILE_SECRET_KEY, so the client cannot enable it.
const TURNSTILE_SITE_KEY = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? "";

/**
 * The only action on the page: an email in, a place on the early access list
 * out.
 *
 * No name, company or "how did you hear about us" — every extra field is a
 * reason to leave. The API is idempotent, so a second submission from the same
 * address lands on the same row, and the position it returns is the real count
 * of people ahead. The list promises product updates only; signing up and
 * buying Pro never require joining it.
 */
export default function WaitlistForm({
  source,
  id,
  onJoined,
  className = "",
}: {
  /** Stored on the row: which form on the page converted. */
  source: string;
  id?: string;
  /** Lets the beta pass fill in the real number on the stub. */
  onJoined?: (position: number | null) => void;
  className?: string;
}) {
  const inputId = useId();
  const errorId = useId();
  const [email, setEmail] = useState("");
  const [status, setStatus] = useState<"idle" | "busy" | "done">("idle");
  const [position, setPosition] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileReset, setTurnstileReset] = useState(0);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (status === "busy") return;
    const value = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setError("Enter a valid email address.");
      return;
    }
    if (TURNSTILE_SITE_KEY && !turnstileToken) {
      setError("Verification is still loading — try again in a second.");
      return;
    }
    setStatus("busy");
    setError(null);
    try {
      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          email: value,
          source,
          ...(TURNSTILE_SITE_KEY ? { turnstileToken } : {}),
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | { ok?: boolean; position?: number; error?: string }
        | null;
      if (!res.ok || !data?.ok) {
        setStatus("idle");
        setError(data?.error ?? "Could not save that right now. Try again.");
        if (TURNSTILE_SITE_KEY) {
          setTurnstileToken("");
          setTurnstileReset((n) => n + 1);
        }
        return;
      }
      const place = typeof data.position === "number" ? data.position : null;
      setPosition(place);
      setStatus("done");
      onJoined?.(place);
    } catch {
      setStatus("idle");
      setError("Network hiccup. Try again.");
      if (TURNSTILE_SITE_KEY) {
        setTurnstileToken("");
        setTurnstileReset((n) => n + 1);
      }
    }
  }

  if (status === "done") {
    return (
      <div
        id={id}
        role="status"
        aria-live="polite"
        className={`flex items-start gap-3.5 rounded-2xl border border-[#DCEBD2] bg-[#F4FAEE] p-5 ${className}`}
      >
        <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[#15803D] text-white">
          <Icon name="check" size={16} />
        </span>
        <div className="min-w-0">
          <p className="font-display text-[15px] font-semibold text-[#0A0A0A]">
            {position
              ? `You're #${position} on the early access list.`
              : "You're on the early access list."}
          </p>
          <p className="mt-1 text-[13.5px] leading-relaxed text-[#4B4B47]">
            One email when there&apos;s something new worth sharing — no card,
            no newsletter.
          </p>
        </div>
      </div>
    );
  }

  return (
    <form id={id} onSubmit={submit} noValidate className={className}>
      <div
        className={`flex flex-col gap-2 rounded-2xl border bg-white p-2 transition-colors focus-within:border-[#B9B9B2] sm:flex-row sm:items-center ${
          error ? "border-[#C81E1E]" : "border-[#E5E5E5]"
        }`}
      >
        <label htmlFor={inputId} className="sr-only">
          Email address
        </label>
        <input
          id={inputId}
          type="email"
          name="email"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            if (error) setError(null);
          }}
          placeholder="you@company.com"
          autoComplete="email"
          inputMode="email"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          className="min-w-0 flex-1 bg-transparent px-4 py-2.5 text-[15px] text-[#0A0A0A] outline-none placeholder:text-[#A1A1AA]"
        />
        <button
          type="submit"
          disabled={status === "busy"}
          className="inline-flex h-12 shrink-0 items-center justify-center gap-2 rounded-[10px] bg-[#171717] px-5 font-display text-[14px] font-semibold text-white transition-colors hover:bg-[#2A2A2A] disabled:cursor-wait"
        >
          {status === "busy" ? (
            "Joining…"
          ) : (
            <>
              Join early access
              <Icon name="arrow-right" size={15} />
            </>
          )}
        </button>
      </div>

      <TurnstileWidget
        siteKey={TURNSTILE_SITE_KEY}
        action="waitlist"
        onToken={setTurnstileToken}
        resetKey={turnstileReset}
        className="mt-2"
      />

      <p className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#A1A1AA]">
        <span>Product updates only</span>
        <span aria-hidden="true">·</span>
        <span>No card</span>
        <span aria-hidden="true">·</span>
        <span>One email</span>
      </p>

      {error && (
        <p
          id={errorId}
          role="alert"
          className="mt-2.5 text-[13px] font-medium text-[#C81E1E]"
        >
          {error}
        </p>
      )}
    </form>
  );
}
