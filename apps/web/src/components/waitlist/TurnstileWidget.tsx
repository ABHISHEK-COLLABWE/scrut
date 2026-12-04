"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";

/**
 * Cloudflare Turnstile's explicit-render widget.
 *
 * The site key is a public value supplied at build time. When it is absent the
 * component renders nothing and the form is unchanged; the server side is the
 * source of truth for whether verification is enforced.
 *
 * Explicit rendering (rather than the implicit `cf-turnstile` class) gives us
 * the widget id needed to reset a spent token after a failed submission. A
 * Turnstile token is single-use, so retrying with the old one would fail even
 * when the network is fine.
 */
type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      theme: "light" | "dark" | "auto";
      appearance: "always" | "execute" | "interaction-only";
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
    }
  ) => string;
  remove: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export default function TurnstileWidget({
  siteKey,
  action,
  onToken,
  resetKey = 0,
  className = "",
}: {
  siteKey: string;
  action: string;
  onToken: (token: string) => void;
  /** Increment to throw away a spent/expired widget and render a fresh one. */
  resetKey?: number;
  className?: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const callback = useRef(onToken);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    callback.current = onToken;
  }, [onToken]);

  // The script may already be cached from a previous mount; in that case
  // onReady will not fire again, so check the global once on mount too.
  useEffect(() => {
    if (typeof window !== "undefined" && window.turnstile) setReady(true);
  }, []);

  useEffect(() => {
    if (!ready || !siteKey || !container.current) return;
    const api = window.turnstile;
    if (!api) return;

    if (widgetId.current) {
      api.remove(widgetId.current);
      widgetId.current = null;
    }

    try {
      widgetId.current = api.render(container.current, {
        sitekey: siteKey,
        action,
        theme: "light",
        // Keep the landing page visually unchanged until Cloudflare decides an
        // interaction is actually needed. A challenge that is never required
        // takes no space.
        appearance: "interaction-only",
        callback: (token) => callback.current(token),
        "expired-callback": () => callback.current(""),
        "error-callback": () => callback.current(""),
      });
    } catch {
      // A blocked/invalid widget must not take the form down with it. The
      // submit handler reports the missing token; the server still enforces.
      widgetId.current = null;
      callback.current("");
    }

    return () => {
      if (widgetId.current) {
        api.remove(widgetId.current);
        widgetId.current = null;
      }
    };
  }, [ready, siteKey, action, resetKey]);

  if (!siteKey) return null;

  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={() => setReady(true)}
        onError={() => setReady(false)}
      />
      <div ref={container} className={className} />
    </>
  );
}
