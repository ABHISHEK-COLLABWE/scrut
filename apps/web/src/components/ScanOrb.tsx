"use client";

import { useEffect, useRef } from "react";

/**
 * The scan's "thinking" orb — Metalforge's `thinking-orbs` effect, style
 * `converge`, drawn on a 2D canvas.
 *
 * Converge is a shell of Fibonacci-distributed dots that slides down its
 * meridians into one dense equatorial ring, holds, then spreads back over the
 * sphere. The original effect is disc-based (one antialiased disc per dot),
 * not a full-screen shader, so porting the math is cheaper and safer than
 * shipping a WebGL context into the scan rail: 150 arcs at ~34px costs
 * nothing, works on every browser, and cannot lose its context mid-scan.
 *
 * The geometry below mirrors the published effect:
 *   - Fibonacci sphere, spherical coordinates, polar angle eased toward π/2
 *   - rotate around Y, then X; perspective-project with a depth fade
 *   - sort back-to-front and draw each disc with its own alpha
 *   - one global fit scale sampled over a full loop so the ball never
 *     breathes because its projected extent changed
 *
 * Motion is decorative: the progressbar next to it carries the real value, so
 * the canvas is hidden from assistive tech, pauses when the tab is hidden, and
 * renders a single still frame when the user prefers reduced motion.
 */

const TAU = Math.PI * 2;
const PERIOD_MS = 4800; // converge's published loop
const DOT_COUNT = 150;

type Dot = {
  x: number;
  y: number;
  z: number;
  r: number;
  a: number;
};

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smooth = (v: number) => 0.5 - 0.5 * Math.cos(TAU * clamp01(v));

/** Evenly spread points on a unit sphere (the golden-angle spiral). */
function fibonacci(i: number, count: number): [number, number, number] {
  const y = 1 - (i / (count - 1)) * 2;
  const ring = Math.sqrt(Math.max(0, 1 - y * y));
  const angle = 2.399963 * i;
  return [Math.cos(angle) * ring, y, Math.sin(angle) * ring];
}

/** Unit vector → [polar angle, azimuth]. */
function toSpherical(v: [number, number, number]): [number, number] {
  return [
    Math.acos(Math.max(-1, Math.min(1, v[1]))),
    Math.atan2(v[2], v[0]),
  ];
}

/** Rotate around Y, then X, carrying radius/alpha/colour through. */
function rotate(
  v: number[],
  yaw: number,
  pitch: number,
): number[] {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const x = v[0]! * cy - v[2]! * sy;
  const z = v[0]! * sy + v[2]! * cy;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  return [x, v[1]! * cp - z * sp, v[1]! * sp + z * cp, v[3]!, v[4]!];
}

/**
 * Project the converge shell at phase `t` (0..1) into dots on a `size` box.
 * Returns unsorted screen-space dots; the caller sorts and scales.
 */
function convergeDots(t: number, size: number): Dot[] {
  const half = size / 2;
  const spread = size * 0.3;
  const perspective = 3.5;
  const ease = smooth(t);
  // The effect scales dot size to the box: a 40px status pill needs 0.55x,
  // otherwise 150 discs merge into one white blob.
  const dotScale =
    size <= 46 ? 0.55 : size <= 190 ? 0.55 + ((size - 46) / 144) * 0.45 : 1;
  const dots: Dot[] = [];

  for (let i = 0; i < DOT_COUNT; i++) {
    const point = fibonacci(i, DOT_COUNT);
    const [polar, azimuth] = toSpherical(point);
    // Slide down the meridian to the equator, then back out.
    const angle = polar + (Math.PI / 2 - polar) * ease;
    const ring = Math.sin(angle);
    const v = rotate(
      [
        Math.cos(azimuth) * ring,
        Math.cos(angle),
        Math.sin(azimuth) * ring,
        0.8 + 0.5 * ease,
        0.9,
      ],
      TAU * t,
      0.4,
    );

    const z = v[2]!;
    const depth = perspective / (perspective - z);
    const fade = clamp01((z + 1.1) / 2.2);

    dots.push({
      x: half + v[0]! * spread * depth,
      y: half + v[1]! * spread * depth,
      z,
      r: dotScale * (0.4 + 1.6 * fade) * depth * v[3]!,
      a: (0.07 + 0.93 * Math.pow(fade, 1.55)) * v[4]!,
    });
  }

  return dots;
}

/**
 * One fit scale for the whole loop, sampled the way the source does: the
 * largest disc edge across twenty phases, then a size-relative scale. Cached
 * because the scan rail can re-render the card many times per second.
 */
const fitCache = new Map<number, number>();

function fitScale(size: number): number {
  const cached = fitCache.get(size);
  if (cached !== undefined) return cached;

  let extent = 0;
  for (let i = 0; i < 20; i++) {
    for (const d of convergeDots(i / 20, size)) {
      extent = Math.max(
        extent,
        Math.abs(d.x - size / 2) + d.r / 2,
        Math.abs(d.y - size / 2) + d.r / 2,
      );
    }
  }

  const scale =
    extent > 1
      ? Math.max(0.55, Math.min(1.7, (0.415 * size) / extent))
      : 1;
  fitCache.set(size, scale);
  return scale;
}

function draw(
  ctx: CanvasRenderingContext2D,
  t: number,
  size: number,
  dpr: number,
  color: string,
) {
  const scale = fitScale(size);
  const half = size / 2;
  // Back-to-front, exactly like the source: nearer dots paint last.
  const dots = convergeDots(t, size).sort((a, b) => a.z - b.z);

  ctx.clearRect(0, 0, size * dpr, size * dpr);
  ctx.fillStyle = color;

  for (const d of dots) {
    const x = half + (d.x - half) * scale;
    const y = half + (d.y - half) * scale;
    const r = d.r * (0.55 + 0.45 * scale);
    if (r <= 0.05 || d.a <= 0.004) continue;
    ctx.globalAlpha = Math.min(1, d.a);
    ctx.beginPath();
    ctx.arc(x * dpr, y * dpr, r * dpr, 0, TAU);
    ctx.fill();
  }

  ctx.globalAlpha = 1;
}

export default function ScanOrb({
  active,
  size = 38,
  label = "reasoning",
  className,
}: {
  /** Animate while the scan is live; freeze on completion. */
  active: boolean;
  /** CSS pixels, square. */
  size?: number;
  /** Status word shown beside the orb. */
  label?: string;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef<number | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dpr = Math.min(3, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // The dot colour lives in CSS so the orb follows the site palette rather
    // than carrying a second, drifting hex value in the component.
    const color =
      getComputedStyle(canvas).getPropertyValue("--orb-dot").trim() ||
      "#5B8CFF";

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    // Static first frame for reduced motion, completion, or no canvas.
    if (!active || reduce) {
      draw(ctx, 0, size, dpr, color);
      return;
    }

    let started = performance.now();
    let last = 0;
    let pausedAt = 0;
    let visible = document.visibilityState !== "hidden";

    const tick = (now: number) => {
      frameRef.current = requestAnimationFrame(tick);
      if (!visible) return;
      // The orb is small and decorative; 30 fps is plenty and leaves the
      // main thread to the transcript stream.
      if (now - last < 1000 / 30) return;
      last = now;

      const phase = ((now - started) / PERIOD_MS) % 1;
      draw(ctx, phase, size, dpr, color);
    };

    const onVisibility = () => {
      visible = document.visibilityState !== "hidden";
      // Rebase so a backgrounded tab resumes where it left off instead of
      // jumping to whatever phase the wall clock reached.
      if (visible && pausedAt > 0) {
        started += performance.now() - pausedAt;
        pausedAt = 0;
      } else if (!visible) {
        pausedAt = performance.now();
      }
    };

    document.addEventListener("visibilitychange", onVisibility);
    frameRef.current = requestAnimationFrame(tick);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    };
  }, [active, size]);

  return (
    <span
      className={`scan-orb${active ? " is-live" : " is-idle"}${
        className ? ` ${className}` : ""
      }`}
      aria-hidden="true"
    >
      <canvas
        ref={canvasRef}
        className="scan-orb-canvas"
        style={{ width: size, height: size }}
      />
      <span className="scan-orb-label">{label}</span>
    </span>
  );
}
