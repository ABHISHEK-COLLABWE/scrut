"use client";

/**
 * The landing hero — the interactive half of the composition. One-shot
 * entrance choreography is CSS-only behind the `motion-pending` class that the
 * inline bootstrap script sets; this component clears it on the demo card's
 * animationend, and runs the compact-viewport glass menu (tablet/mobile) with
 * Escape / outside-pointer / link-click close, focus-on-open and `inert`
 * management, matching the spec.
 */

import { useEffect, useRef, useState } from "react";
import AuthControls from "@/components/AuthControls";
import BrandMark from "@/components/BrandMark";
import HoverPrefetchLink from "@/components/HoverPrefetchLink";

/* Mirrors the CSS collapse rules: any width the header collapses at. */
const NARROW_MQ = "(max-width: 790px), (max-width: 1100px) and (orientation: portrait)";

export default function LandingHero() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const headerActionsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mq = window.matchMedia(NARROW_MQ);
    const apply = () => setNarrow(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  /* The secondary CTA is the last actor in the entrance timeline, so its
     animationend is the cue that everything has landed — that, not a timeout,
     is what retires the pending state. */
  useEffect(() => {
    const w = window as typeof window & { __veprocMotionFallback?: number };
    const last = document.querySelector(".veproc2 .secondary-cta");
    if (!last) return;
    const reveal = () => {
      document.documentElement.classList.remove("motion-pending");
      if (w.__veprocMotionFallback !== undefined) {
        clearTimeout(w.__veprocMotionFallback);
        w.__veprocMotionFallback = undefined;
      }
    };
    last.addEventListener("animationend", reveal);
    return () => last.removeEventListener("animationend", reveal);
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    const onPointer = (e: PointerEvent) => {
      const header = headerRef.current;
      if (header && e.target instanceof Node && !header.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointer);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointer);
    };
  }, [menuOpen]);

  const toggleMenu = () => {
    setMenuOpen((open) => {
      const next = !open;
      if (next) {
        setTimeout(() => headerActionsRef.current?.querySelector<HTMLAnchorElement>("a")?.focus(), 0);
      }
      return next;
    });
  };

  return (
    <div className="veproc2 viewport">
      <section className="screen" id="screen" data-veproc2-hero>
        {/* The key lives in the file, not in the browser: each frame's own
            luminance was baked into its alpha channel, so the black room is
            genuinely transparent and the white page shows through it.
            `filter: url(#…)` on a <video> is dropped by GPU-accelerated
            Chrome, which is why the SVG-filter version rendered white in a
            software capture and black on a real machine. */}
        <video className="background" autoPlay muted loop playsInline disablePictureInPicture aria-hidden="true">
          <source src="/hero-keyed.webm?v=2" type="video/webm" />
        </video>

        {/* The veil: the hero's ground is flat white, so a white vignette
            painted over the frame erases the ambient rays that survive the
            key. It is an ellipse centred on the bloom, transparent inside
            and solid white outside. */}
        <div className="rays-veil" aria-hidden="true" />

        {/* The page's column rules continue through the hero. They are the
            same `.lf-vert-lines` box the sections below use, so the two sets
            land on one grid, and this copy carries a mask that opens the
            bloom's own ellipse so no rule crosses the petals. */}
        <div
          className="lf-vert-lines lf-vert-lines--hero"
          aria-hidden="true"
        />

        <header ref={headerRef} className={menuOpen ? "header menu-open" : "header"}>
          {/* The shipped navbar's arrangement: mark + wordmark pressing the
              left edge, the links pushed to the right, account controls last. */}
          <a href="#screen" className="brand" aria-label="RepoRadar home">
            <BrandMark size={22} />
            <span className="wordmark">REPORADAR</span>
          </a>

          <div ref={headerActionsRef} id="tablet-navigation" className="header-actions" inert={narrow && !menuOpen}>
            <nav className="nav" onClick={() => setMenuOpen(false)}>
              <a href="#product">Product</a>
              <a href="#pricing">Pricing</a>
              <a href="#faqs">FAQs</a>
            </nav>
            <AuthControls />
          </div>

          <button
            type="button"
            className="menu-toggle"
            aria-expanded={menuOpen}
            aria-controls="tablet-navigation"
            onClick={toggleMenu}
          >
            <svg width="18" height="14" viewBox="0 0 18 14" aria-hidden="true" focusable="false">
              <line className="toggle-line toggle-line-1" x1="1" y1="3.25" x2="17" y2="3.25" stroke="#171717" strokeWidth="1.7" strokeLinecap="round" />
              <line className="toggle-line toggle-line-2" x1="1" y1="10.75" x2="17" y2="10.75" stroke="#171717" strokeWidth="1.7" strokeLinecap="round" />
            </svg>
          </button>
        </header>

        <section className="hero">
          <div className="hero-content">
            <h1 className="hero-title">
              <span className="line line-one">
                <span className="line-reveal">Security review built</span>
              </span>
              <span className="line line-two">
                <span className="line-reveal">for the way you vibe-code.</span>
              </span>
            </h1>
            <p className="hero-copy">
              Point RepoRadar at your repo and a panel of AI agents — scanners, a
              red team, a blue team and a judge — returns a prioritized report
              with a fix for every finding. In minutes, not sprints.
            </p>
            <div className="cta-row">
              <HoverPrefetchLink href="/dashboard" className="primary-cta">
                <span className="label">Start your free scan</span>
                <span className="arrow-box" aria-hidden="true">
                  <svg width="14" height="14" viewBox="0 0 14 14" focusable="false">
                    <path d="M2 7 H11.4 M7.6 3.4 L11.4 7 L7.6 10.6" stroke="#fff" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </span>
              </HoverPrefetchLink>
              <HoverPrefetchLink href="/scan/demo" className="secondary-cta">
                <span className="lf-live-dot" aria-hidden="true" />
                View a demo scan
              </HoverPrefetchLink>
            </div>
          </div>
        </section>
      </section>
    </div>
  );
}
