"use client";

/**
 * The landing hero: the dark full-bleed cinematic composition. The body voice
 * is the vendored Instrument Sans; the headline mirrors the reference's local
 * Archivo lookup and falls through to Arial. The video is the reference asset
 * itself; the glass demo card and the white CTA are the two anchors the layout
 * is measured from.
 *
 * All entrance choreography is CSS behind the `motion-pending` class the page
 * bootstrap sets before first paint. The demo card is the last actor, so its
 * animationend retires the gate early; the page also carries a 3500ms fallback.
 */

import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import BrandMark from "@/components/BrandMark";
import HoverPrefetchLink from "@/components/HoverPrefetchLink";
import { hasClerkSessionCookie } from "@/lib/clerk-availability";

/* The signed-in account pill (Clerk avatar + menu). Loaded as a separate
   client chunk only when the visitor carries a session cookie, so the landing
   stays Clerk-free for signed-out visitors. The loading placeholder keeps the
   white pill's footprint while that chunk arrives; the pre-paint session hint
   already hides its label, so no Sign Up text flashes. */
const HeroClerkAccount = dynamic(() => import("./HeroClerkAccount"), {
  ssr: false,
  loading: () => (
    <span className="sign-up" aria-hidden="true">
      <span className="roll-label">
        <span className="roll-text">Sign Up</span>
        <span className="roll-text roll-text-ghost">Sign Up</span>
      </span>
    </span>
  ),
});

/* Mirrors the CSS collapse rules: tablet, and portrait tablets. Mobile is
   included by the max-width arm. */
const NARROW_MQ =
  "(max-width: 900px), (max-width: 1100px) and (orientation: portrait)";

const TIME_FORMAT = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});
const DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
});
const ZONE_FORMAT = new Intl.DateTimeFormat("en-US", {
  timeZoneName: "short",
});

function zoneName(date: Date) {
  return (
    ZONE_FORMAT.formatToParts(date).find((part) => part.type === "timeZoneName")
      ?.value ?? "Local time"
  );
}

/* Two stacked copies of the same label: the first rolls out, the second rolls
   in. The copy is hidden from assistive technology so the link still reads as
   one label. */
function RollingLabel({ text }: { text: string }) {
  return (
    <span className="roll-label">
      <span className="roll-text">{text}</span>
      <span className="roll-text roll-text-ghost" aria-hidden="true">
        {text}
      </span>
    </span>
  );
}

/* The signed-out header pill. Rendered on the server so crawlers and no-JS
   visitors see it; the pre-paint session hint hides its label for signed-in
   visitors until the account island swaps it out. */
function SignUpLink() {
  return (
    <Link className="sign-up" href="/sign-up">
      <RollingLabel text="Sign Up" />
    </Link>
  );
}

export default function LandingHero() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const headerRef = useRef<HTMLElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const ctasRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [videoReady, setVideoReady] = useState(false);

  /* A session cookie flips the header from Sign Up to the Clerk account pill.
     Read after mount only: the server has no business rendering per-visitor
     auth state on a cacheable landing. */
  useEffect(() => {
    setHasSession(hasClerkSessionCookie());
  }, []);

  /* The backdrop is a decorative clip. Paint its poster immediately and attach
     the source only after the page has loaded and the browser is idle, so the
     headline and CTA never queue behind it. The file is self-hosted and
     compressed (724 KB, down from the 6.1 MB 1080p original), so the deferred
     download is cheap even on mobile data. */
  useEffect(() => {
    let cancelled = false;
    let timer = 0;
    const start = () => {
      if (cancelled) return;
      // The clip is decoration: never spend bandwidth on it for visitors who
      // asked for reduced motion or are on a data-saving / 2G connection. The
      // poster frame still fills the stage.
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const conn = (
        navigator as Navigator & {
          connection?: { saveData?: boolean; effectiveType?: string };
        }
      ).connection;
      if (conn?.saveData || /(^|-)2g$/.test(conn?.effectiveType ?? "")) return;
      const w = window as Window & {
        requestIdleCallback?: (
          cb: () => void,
          opts?: { timeout: number }
        ) => number;
      };
      if (typeof w.requestIdleCallback === "function") {
        w.requestIdleCallback(
          () => {
            if (!cancelled) setVideoReady(true);
          },
          { timeout: 1200 }
        );
      } else {
        timer = window.setTimeout(() => {
          if (!cancelled) setVideoReady(true);
        }, 200);
      }
    };
    if (document.readyState === "complete") start();
    else window.addEventListener("load", start, { once: true });
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener("load", start);
    };
  }, []);

  useEffect(() => {
    if (!videoReady) return;
    const video = videoRef.current;
    if (!video) return;
    video.load();
    void video.play().catch(() => undefined);
  }, [videoReady]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia(NARROW_MQ);
    const sync = () => {
      setNarrow(mq.matches);
      if (!mq.matches) setMenuOpen(false);
    };
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  /* The secondary CTA is the final actor. Retire the gate on its
     animationend, not a timeout, and clear the page-level fallback so a slow
     tab cannot re-hide the composition after it has landed. */
  useEffect(() => {
    const last = ctasRef.current?.querySelector<HTMLElement>(".secondary-cta");
    const w = window as typeof window & { __veprocMotionFallback?: number };
    if (!last) return;
    const reveal = () => {
      document.documentElement.classList.remove("motion-pending");
      if (w.__veprocMotionFallback !== undefined) {
        clearTimeout(w.__veprocMotionFallback);
        w.__veprocMotionFallback = undefined;
      }
    };
    const onEnd = (event: AnimationEvent) => {
      if (event.target === last) reveal();
    };
    last.addEventListener("animationend", onEnd);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) reveal();
    return () => last.removeEventListener("animationend", onEnd);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        toggleRef.current?.focus();
      }
    };
    const onPointer = (event: PointerEvent) => {
      const header = headerRef.current;
      if (header && event.target instanceof Node && !header.contains(event.target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    const frame = requestAnimationFrame(() => {
      panelRef.current?.querySelector<HTMLAnchorElement>("a")?.focus();
    });
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [menuOpen]);

  return (
    <div className="veproc2 viewport">
      <section className="screen" id="screen" data-veproc2-hero>
        <video
          ref={videoRef}
          className="background"
          poster="/hero-flower-poster.webp"
          autoPlay
          muted
          loop
          playsInline
          preload="none"
          disablePictureInPicture
          aria-hidden="true"
        >
          {videoReady && <source src="/hero-flower.mp4?v=1" type="video/mp4" />}
        </video>

        <header ref={headerRef} className={menuOpen ? "header menu-open" : "header"}>
          <a className="brand" href="#screen" aria-label="Orpe home">
            <BrandMark size={25} />
            <span className="brand-name">Orpe</span>
          </a>

          <div
            ref={panelRef}
            id="tablet-navigation"
            className="header-actions"
            inert={narrow && !menuOpen}
          >
            <nav className="nav" aria-label="Primary" onClick={() => setMenuOpen(false)}>
              <a className="nav-link is-active" href="#screen" aria-current="page">
                <RollingLabel text="Home" />
              </a>
              <a className="nav-link" href="#product">
                <RollingLabel text="Product" />
              </a>
              <a className="nav-link" href="#pricing">
                <RollingLabel text="Pricing" />
              </a>
              <a className="nav-link" href="#faqs">
                <RollingLabel text="FAQs" />
              </a>
            </nav>

            <div className="time-panel">
              <span className="time-label" suppressHydrationWarning>
                Timezone{" "}
                <span className="time-zone" suppressHydrationWarning>
                  {zoneName(now)}
                </span>
              </span>
              <span className="time-value" suppressHydrationWarning>
                {TIME_FORMAT.format(now)}&nbsp; • &nbsp;{DATE_FORMAT.format(now)}
              </span>
            </div>

            {hasSession ? (
              <HeroClerkAccount fallback={<SignUpLink />} />
            ) : (
              <SignUpLink />
            )}
          </div>

          <button
            ref={toggleRef}
            className="menu-toggle"
            type="button"
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            aria-expanded={menuOpen}
            aria-controls="tablet-navigation"
            onClick={() => setMenuOpen((open) => !open)}
          >
            <svg viewBox="0 0 20 20" aria-hidden="true" focusable="false">
              <line className="bar bar-top" x1="2" y1="6.5" x2="18" y2="6.5" />
              <line className="bar bar-bottom" x1="2" y1="13.5" x2="18" y2="13.5" />
            </svg>
          </button>
        </header>

        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-content">
            <h1 className="hero-title" id="hero-title">
              <span className="line line-one">
                <span className="line-reveal">Vibe-coded apps are vulnerable.</span>
              </span>
              <span className="line line-two">
                <span className="line-reveal">We make sure yours isn’t.</span>
              </span>
            </h1>

            {/* Answer-first: the first sentence under the H1 names the real
                inputs and outputs in ~46 words, so an answer engine quoting
                the top of the page describes the product accurately. */}
            <p className="hero-copy">
              Drop in your project — a zip, a single file or a live URL — and a
              panel of AI agents: scanners, a red team, a blue team and a judge.
              You get a prioritized report with evidence and a fix for every
              finding. In minutes, not sprints.
            </p>

            <div ref={ctasRef} className="hero-ctas">
              {/* Signed-out visitors land on the sign-in page (Clerk's
                  fallback sends them on to the dashboard). It is an auth
                  route, so the hover intent prefetch stays off and the click
                  does the work. */}
              <HoverPrefetchLink href="/sign-in" prefetch={false} className="primary-cta">
                <span className="label">
                  <RollingLabel text="Get started" />
                </span>
                <span className="arrow-box" aria-hidden="true">
                  <svg viewBox="0 0 14 14" fill="none" focusable="false">
                    <path
                      d="M2.5 11.5 L11.5 2.5"
                      stroke="#fff"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                    />
                    <path
                      d="M4.6 2.5 H11.5 V9.4"
                      stroke="#fff"
                      strokeWidth="1.5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
              </HoverPrefetchLink>
              <HoverPrefetchLink href="/scan/demo" className="secondary-cta">
                <span className="watch-dot" aria-hidden="true" />
                <span className="label">
                  <RollingLabel text="Watch Demo" />
                </span>
              </HoverPrefetchLink>
            </div>
          </div>
        </section>
      </section>
    </div>
  );
}