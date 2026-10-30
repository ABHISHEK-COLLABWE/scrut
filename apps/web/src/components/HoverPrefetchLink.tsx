"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, type ComponentProps, type PropsWithChildren } from "react";
import { HOVER_DWELL_MS, speculateAllowed } from "@/lib/speculate";

type LinkProps = PropsWithChildren<Omit<ComponentProps<typeof Link>, "href"> & { href: string }>;
type ChromiumNavigator = Navigator & {
  connection?: { saveData?: boolean; effectiveType?: string };
};

/**
 * A Link that starts fetching its destination while the pointer rests on it —
 * the split second before a desktop click — instead of at the click.
 *
 * Why this matters here: scan reports are dynamic server renders (a ~1.7s
 * Mumbai DB round-trip happens at click time today). Prefetching on
 * hover-intent moves that cost to the moment the visitor's cursor arrives —
 * they usually choose a row seconds before clicking it.
 *
 * The policy (who, how fast) lives in lib/speculate.ts; this component is
 * just the mechanics:
 * - pointer rests HOVER_DWELL_MS → router.prefetch() → the RSC payload for
 *   the destination is rendered and cached before the click; leaving early
 *   cancels the timer;
 * - focus arms instantly (no dwell for keyboard users — they click with
 *   Enter right away);
 * - once started, the prefetch runs to completion — halving a request half
 *   its payload does nobody any good;
 * - touch/mobile devices fail speculateAllowed hard and keep today's
 *   behavior byte-for-byte.
 */
export default function HoverPrefetchLink({ children, ...rest }: LinkProps) {
  const router = useRouter();
  const dwell = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prefetched = useRef(false);

  function speculate() {
    if (prefetched.current || dwell.current) return;
    if (
      !speculateAllowed({
        matchMedia: window.matchMedia?.bind(window),
        connection: (window.navigator as ChromiumNavigator).connection,
      })
    ) {
      return;
    }
    dwell.current = setTimeout(() => {
      dwell.current = null;
      prefetched.current = true;
      // Fire-and-forget in this Next version: prefetch failures are swallowed
      // inside the router's own transition, so a lost speculative fetch never
      // surfaces — the click still works through the normal path.
      router.prefetch(rest.href);
    }, HOVER_DWELL_MS);
  }

  function disarm() {
    if (dwell.current) {
      clearTimeout(dwell.current);
      dwell.current = null;
    }
  }

  return (
    <Link
      {...rest}
      onPointerEnter={speculate}
      onPointerLeave={disarm}
      onFocus={speculate}
      onBlur={disarm}
    >
      {children}
    </Link>
  );
}
