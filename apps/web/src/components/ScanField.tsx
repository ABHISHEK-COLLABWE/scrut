"use client";

import { useEffect, useRef } from "react";

/**
 * The hero's interactive backdrop: a dot lattice being swept by a scanner.
 *
 * References, and what was taken from each:
 *   - React Bits "Dot Grid" (reactbits.dev/backgrounds/dot-grid) — a pointer
 *     should disturb the field locally rather than animate everything, and a
 *     click should visibly ripple outward.
 *   - Animate UI "Topography" (animate-ui.com/docs/backgrounds/topography) —
 *     the calm, paper-like register: hairline geometry, low contrast, motion
 *     that suggests instrumentation instead of decoration.
 *   - OriginKit "Dot Matrix" — a regular lattice reads as a measurement
 *     surface; random particles read as a screensaver.
 *
 * Both of those are installed by copying a component in (shadcn-style) and the
 * React Bits grid is WebGL2-only. This is written against Canvas 2D instead, so
 * there is no new dependency, no shader compilation, and a guaranteed still
 * frame on machines without WebGL. It also lets the effect inherit the hero's
 * own `--hero-blue`, which a vendor component would hardcode.
 *
 * What it does, in order of subtlety:
 *   1. a hairline dot lattice in ink, at ~16% opacity
 *   2. a wide diagonal band sweeps left→right every 12s, lifting dots into the
 *      brand blue — the "scan"
 *   3. the pointer lifts and slightly displaces dots within 150px
 *   4. a click sends a ring outward that lights dots as it passes
 *
 * Performance and taste constraints, all deliberate:
 *   - DPR capped at 1.5: the field is low-contrast texture, not type; full 3x
 *     retina triples the pixel work for no visible gain here.
 *   - rAF stops when the hero leaves the viewport or the tab is hidden.
 *   - `prefers-reduced-motion` renders one static frame and never starts a
 *     loop; the sweep is drawn at a fixed phase so the hero still has a
 *     composition rather than an empty band.
 *   - aria-hidden + pointer-events-none: it is decoration behind the copy.
 */
export default function ScanField({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const hero = canvas.closest(".hero");
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    // Inherit the landing palette instead of repeating it. getPropertyValue on
    // the canvas resolves the inherited custom property from `.landing`.
    const blue = getComputedStyle(canvas).getPropertyValue("--hero-blue").trim() || "#2F6BFF";

    const GAP = 26;
    const BASE_R = 1.2;
    const SWEEP_MS = 12_000;
    const SWEEP_HALF_WIDTH = 190;
    const POINTER_RADIUS = 150;
    const POINTER_PUSH = 7;
    const RIPPLE_SPEED = 0.55; // px per ms
    const RIPPLE_WIDTH = 38;
    const RIPPLE_LIFE = 1600;

    type Ripple = { x: number; y: number; start: number };

    let width = 0;
    let height = 0;
    let raf = 0;
    let running = false;
    let inView = true;
    let pointer: { x: number; y: number } | null = null;
    const ripples: Ripple[] = [];
    // Cached layout box. Reading it per pointermove forces a style/layout flush
    // on every mouse event; the hero only moves when the page scrolls or the
    // window resizes, so both of those refresh it instead.
    let bounds = canvas.getBoundingClientRect();
    const refreshBounds = (): void => {
      bounds = canvas.getBoundingClientRect();
    };

    const setSize = (): void => {
      refreshBounds();
      const rect = bounds;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = Math.max(1, Math.round(rect.width));
      height = Math.max(1, Math.round(rect.height));
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    /** Smooth 0→1 ramp, so dots fade rather than pop at the band's edge. */
    const falloff = (distance: number, width: number): number => {
      const t = Math.max(0, 1 - distance / width);
      return t * t * (3 - 2 * t);
    };

    const draw = (now: number): void => {
      ctx.clearRect(0, 0, width, height);

      const reducedNow = reduced.matches;
      // A still frame puts the sweep at 42% — across the copy, but the white
      // wash sits above it, so the headline stays clean.
      const phase = reducedNow ? 0.42 : (now % SWEEP_MS) / SWEEP_MS;
      const sweepX = phase * (width + 2 * SWEEP_HALF_WIDTH) - SWEEP_HALF_WIDTH;

      // Live ripples first: drop expired ones once, so the draw loop is constant.
      const live = ripples.filter((r) => now - r.start < RIPPLE_LIFE);
      ripples.length = 0;
      ripples.push(...live);

      // Base lattice: one path, one fill. 1,500 individual fills would be the
      // whole frame budget; arcs in a single path are a fraction of it.
      ctx.beginPath();
      for (let y = GAP / 2; y < height; y += GAP) {
        for (let x = GAP / 2; x < width; x += GAP) {
          // The pointer's *base* displacement changes where the dot sits, so
          // the base pass has to know about it too; the active pass below only
          // adds colour and size.
          let dx = 0;
          let dy = 0;
          if (pointer && !reducedNow) {
            const px = x - pointer.x;
            const py = y - pointer.y;
            const d = Math.hypot(px, py);
            if (d < POINTER_RADIUS && d > 0.01) {
              const push = falloff(d, POINTER_RADIUS) * POINTER_PUSH;
              dx = (px / d) * push;
              dy = (py / d) * push;
            }
          }
          ctx.moveTo(x + dx + BASE_R, y + dy);
          ctx.arc(x + dx, y + dy, BASE_R, 0, Math.PI * 2);
        }
      }
      ctx.fillStyle = "rgba(23, 42, 84, 0.14)";
      ctx.fill();

      // Active dots: the sweep, the pointer's lift, and any passing ripple.
      // Quantising alpha into 4 buckets would save fillStyle writes, but at
      // this dot count the clear win is only drawing dots that are actually
      // lit — usually 8–12% of the grid.
      for (let y = GAP / 2; y < height; y += GAP) {
        for (let x = GAP / 2; x < width; x += GAP) {
          // The band is skewed with y so it reads as a scan line crossing a
          // surface, not a vertical wipe.
          const sweepDist = Math.abs(x - sweepX + (y - height / 2) * 0.35);
          let intensity = falloff(sweepDist, SWEEP_HALF_WIDTH) * 0.9;

          let px = 0;
          let py = 0;
          if (pointer && !reducedNow) {
            const ddx = x - pointer.x;
            const ddy = y - pointer.y;
            const d = Math.hypot(ddx, ddy);
            if (d < POINTER_RADIUS && d > 0.01) {
              const t = falloff(d, POINTER_RADIUS);
              intensity = Math.max(intensity, t);
              px = (ddx / d) * t * POINTER_PUSH;
              py = (ddy / d) * t * POINTER_PUSH;
            }
          }

          for (const r of live) {
            const elapsed = now - r.start;
            const ring = elapsed * RIPPLE_SPEED;
            const dist = Math.abs(Math.hypot(x - r.x, y - r.y) - ring);
            if (dist < RIPPLE_WIDTH) {
              intensity = Math.max(intensity, falloff(dist, RIPPLE_WIDTH) * 0.85);
            }
          }

          if (intensity < 0.02) continue;

          const radius = BASE_R + intensity * 1.3;
          ctx.globalAlpha = Math.min(1, intensity) * 0.85;
          ctx.fillStyle = blue;
          ctx.beginPath();
          ctx.arc(x + px, y + py, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    };

    const loop = (now: number): void => {
      draw(now);
      raf = running ? requestAnimationFrame(loop) : 0;
    };

    const sync = (): void => {
      const shouldRun = !reduced.matches && inView && !document.hidden;
      if (shouldRun === running) return;
      running = shouldRun;
      if (running) {
        raf = requestAnimationFrame(loop);
      } else if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
        // Leaving the loop mid-sweep would freeze a half-lit band in place.
        // Paint one clean frame at the current time instead.
        draw(performance.now());
      }
    };

    const onPointerMove = (event: PointerEvent): void => {
      // Coarse pointers (touch) have no hover state; without this a tap would
      // leave a permanent hotspot under the finger.
      if (event.pointerType !== "mouse" && event.pointerType !== "pen") return;
      pointer = { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
      if (reduced.matches) draw(performance.now());
    };

    const onPointerLeave = (): void => {
      pointer = null;
      if (reduced.matches) draw(performance.now());
    };

    const onPointerDown = (event: PointerEvent): void => {
      if (reduced.matches) return;
      if (hero && event.target instanceof Node && !hero.contains(event.target)) return;
      ripples.push({
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top,
        start: performance.now(),
      });
      // Bound the array even if the loop is paused and cannot expire entries.
      if (ripples.length > 6) ripples.shift();
      sync();
    };

    const onVisibility = (): void => sync();
    const onReducedChange = (): void => sync();

    setSize();
    draw(performance.now());

    const resizeObserver = new ResizeObserver(() => {
      setSize();
      draw(performance.now());
    });
    resizeObserver.observe(canvas);

    const intersection = new IntersectionObserver(
      ([entry]) => {
        inView = entry?.isIntersecting ?? true;
        sync();
      },
      { rootMargin: "120px" }
    );
    if (hero) intersection.observe(hero);

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("scroll", refreshBounds, { passive: true });
    window.addEventListener("resize", refreshBounds, { passive: true });
    document.addEventListener("pointerleave", onPointerLeave);
    document.addEventListener("visibilitychange", onVisibility);
    reduced.addEventListener("change", onReducedChange);

    sync();

    return () => {
      running = false;
      if (raf) cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      intersection.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("scroll", refreshBounds);
      window.removeEventListener("resize", refreshBounds);
      document.removeEventListener("pointerleave", onPointerLeave);
      document.removeEventListener("visibilitychange", onVisibility);
      reduced.removeEventListener("change", onReducedChange);
    };
  }, []);

  return (
    <canvas
      ref={ref}
      aria-hidden="true"
      data-scan-field=""
      className={`pointer-events-none absolute inset-0 h-full w-full ${className}`}
    />
  );
}
