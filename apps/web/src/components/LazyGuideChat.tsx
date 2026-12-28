"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";

/**
 * The floating guide, loaded only after the page has settled.
 *
 * GuideChat is a support leaf, not part of the first screen. Importing it
 * directly from the root layout put its bundle on every route's critical
 * path. `ssr: false` plus a short delay (or the first real interaction) keeps
 * the launcher available without letting it compete with the hero for
 * bandwidth or main-thread time. The launcher's rest pose is inline SVG, so
 * it can never become a late Largest Contentful Paint element.
 */
const GuideChat = dynamic(() => import("./GuideChat"), { ssr: false });

const WAKE_EVENTS = ["pointerdown", "keydown", "scroll", "touchstart"] as const;

export default function LazyGuideChat() {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const reveal = () => setReady(true);
    // A visitor who starts reading or scrolling wants the page first; the
    // guide can follow. Two seconds is late enough to stay out of the hero's
    // entrance and early enough that the launcher is there when someone looks
    // for it. The first real interaction wakes it immediately.
    const timer = window.setTimeout(reveal, 2000);
    for (const event of WAKE_EVENTS) {
      window.addEventListener(event, reveal, { once: true, passive: true });
    }
    return () => {
      window.clearTimeout(timer);
      for (const event of WAKE_EVENTS) {
        window.removeEventListener(event, reveal);
      }
    };
  }, []);

  return ready ? <GuideChat /> : null;
}
