"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * The scan canvas as an instrument — mirofish-style.
 *
 * The map inside is exactly the component this repo ships (the graph engine
 * stays untouched); this frame adds the two things that make a canvas feel
 * like a canvas:
 *
 *   wheel  scroll down = zoom IN, scroll up = zoom OUT (the reference
 *          page's mapping, clamped 0.6–1.6, centre-anchored)
 *   drag   pointer-drag pans the map when the scaled content overflows
 *          (mouse only — touch keeps the map's native scroll)
 *   HUD    bottom-right steppers for precision, and a reset
 *
 * The zoom is a flat `transform: scale()` on the map's wrapper, so the map
 * never re-lays out: pills land at their drawn spot and hit-testing simply
 * follows the transform. Camera transitions ease; `prefers-reduced-motion`
 * gets an instant camera.
 */

const Z_MIN = 0.6;
const Z_MAX = 1.6;
/** Per wheel-notch zoom factor. Trackpads send many smaller deltas; Math.exp
 *  makes the camera rate continuous across both input styles. */
const WHEEL_RATE = 0.0009;

export default function ProcessPanel({
  children,
}: {
  children: React.ReactNode;
}) {
  const [zoom, setZoom] = useState(1);
  const [hint, setHint] = useState(true);
  const [panning, setPanning] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; l: number; t: number } | null>(
    null
  );

  /** Inner scroller of the map — a stable class the map has shipped since day
   *  one, resolved lazily. Reach-in is deliberately read-only: the frame moves
   *  pixels, it does not own layout. */
  const scroller = useCallback((): HTMLElement | null => {
    return frameRef.current?.querySelector<HTMLElement>(".mm-scroll") ?? null;
  }, []);

  const clamp = (z: number) => Math.min(Z_MAX, Math.max(Z_MIN, z));

  const bump = useCallback((next: number) => {
    setZoom(z => clamp(next));
    setHint(false);
  }, []);

  /* Wheel/trackpad camera. preventDefault: while the camera is active the
     wheel is the zoom control, exactly like the reference console — the map
     below keeps its native scroll for panning, and touch keeps it too. */
  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY === 0) return;
      e.preventDefault();
      // deltaY > 0 (scroll down) = zoom in — the mirofish mapping.
      const factor = Math.exp(e.deltaY * WHEEL_RATE);
      setZoom(z => clamp(z * factor));
      setHint(false);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  /* Mouse drag to pan: the map's own scroller moves at the inverse of the
     zoom, so content follows the hand at 1:1 on screen. */
  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === "touch" || e.button !== 0) return;
      const sc = scroller();
      if (!sc) return;
      drag.current = { x: e.clientX, y: e.clientY, l: sc.scrollLeft, t: sc.scrollTop };
      setPanning(true);
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    [scroller]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const d = drag.current;
      if (!d) return;
      const sc = scroller();
      if (!sc) return;
      sc.scrollLeft = d.l - (e.clientX - d.x) / zoom;
      sc.scrollTop = d.t - (e.clientY - d.y) / zoom;
    },
    [scroller, zoom]
  );

  const endPan = useCallback(() => {
    drag.current = null;
    setPanning(false);
  }, []);

  return (
    <div
      ref={frameRef}
      className={`scanp${panning ? " scanp--dragging" : ""}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPan}
      onPointerCancel={endPan}
      onPointerLeave={endPan}
    >
      <div
        className="scanp-cam"
        style={{ transform: `scale(${zoom})` }}
        aria-label="Scan canvas"
      >
        {children}
      </div>

      {hint ? (
        <p className="scanp-hint" aria-hidden="true">
          Scroll to zoom · drag to pan
        </p>
      ) : null}

      <div className="scanp-hud" role="group" aria-label="Canvas zoom">
        <button
          type="button"
          className="scanp-btn"
          onClick={() => bump(zoom / 1.16)}
          disabled={zoom <= Z_MIN + 0.001}
          aria-label="Zoom out"
        >
          −
        </button>
        <span className="scanp-amt" aria-hidden="true">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          className="scanp-btn"
          onClick={() => bump(zoom * 1.16)}
          disabled={zoom >= Z_MAX - 0.001}
          aria-label="Zoom in"
        >
          +
        </button>
        <button
          type="button"
          className="scanp-btn"
          onClick={() => bump(1)}
          disabled={Math.abs(zoom - 1) < 0.001}
          aria-label="Reset zoom to 100%"
        >
          ⤾
        </button>
      </div>
    </div>
  );
}
