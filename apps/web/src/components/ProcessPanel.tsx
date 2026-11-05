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
 *   drag   pointer-drag pans the zoomed map (mouse only — touch keeps the
 *          browser's own gesture handling)
 *   HUD    bottom-right steppers for precision, and a reset
 *
 * The map fits itself to the stage, so at 100% the whole scan is visible and
 * the canvas never grows scrollbars. Zoom scales the wrapper and drag moves
 * it by a clamped screen offset: the camera pans pixels, not a scroll
 * position, so there is no scroll rail to see no matter how far it zooms.
 */

const Z_MIN = 0.6;
const Z_MAX = 1.6;
/** Per wheel-notch zoom factor. Trackpads send many smaller deltas; Math.exp
 *  makes the camera rate continuous across both input styles. */
const WHEEL_RATE = 0.0009;
/** Pixels a press must travel before it counts as a pan instead of a click. */
const DRAG_THRESHOLD = 4;
/** Where the camera scales from, as fractions of the frame — mirrors the
 *  transform-origin on `.scanp-cam`. */
const ORIGIN_Y = 0.42;

export default function ProcessPanel({
  children,
}: {
  children: React.ReactNode;
}) {
  const [zoom, setZoom] = useState(1);
  const [hint, setHint] = useState(true);
  const [panning, setPanning] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const frameRef = useRef<HTMLDivElement>(null);
  const frameSize = useRef({ w: 0, h: 0 });
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(
    null
  );
  /** True once the press has travelled far enough to be a pan, not a click. */
  const dragging = useRef(false);

  useEffect(() => {
    const el = frameRef.current;
    if (!el) return;
    const read = () => {
      frameSize.current = { w: el.clientWidth, h: el.clientHeight };
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const clamp = (z: number) => Math.min(Z_MAX, Math.max(Z_MIN, z));

  /**
   * Keep the scaled canvas overlapping the frame: a drag may not throw a
   * branch entirely out of view. Bounds follow where the scale origin sits —
   * the frame only overflows by (z-1) around it, and that overflow is all
   * there is to pan.
   */
  const clampPan = useCallback((p: { x: number; y: number }, z: number) => {
    const { w, h } = frameSize.current;
    const mx = Math.max(0, (w * (z - 1)) / 2);
    const up = Math.max(0, h * (z - 1) * ORIGIN_Y);
    const down = Math.max(0, h * (z - 1) * (1 - ORIGIN_Y));
    return {
      x: Math.min(mx, Math.max(-mx, p.x)),
      y: Math.min(up, Math.max(-down, p.y)),
    };
  }, []);

  // Zooming back out must not leave the canvas parked off-centre.
  useEffect(() => {
    setPan((p) => clampPan(p, zoom));
  }, [zoom, clampPan]);

  const bump = useCallback((next: number) => {
    setZoom(z => clamp(next));
    setHint(false);
  }, []);

  const reset = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setHint(false);
  }, []);

  /* Wheel/trackpad camera. preventDefault: while the camera is active the
     wheel is the zoom control, exactly like the reference console. */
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

  /* Mouse drag to pan. The offset is applied after the scale, so the content
     follows the hand 1:1 on screen at any zoom.

     Capture deliberately starts on the first *move*, not on the press:
     capturing at pointerdown retargets the follow-up `click` to this frame,
     and a click retargeted past the map means the vulnerability pills, the
     dossier buttons and the zoom HUD never receive theirs — the report looks
     dead to the mouse. A press that never crosses the threshold stays a
     plain click and lands where the reader aimed. */
  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === "touch" || e.button !== 0) return;
      drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
      dragging.current = false;
    },
    [pan.x, pan.y]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const d = drag.current;
      if (!d) return;
      if (!dragging.current) {
        if (
          Math.abs(e.clientX - d.x) < DRAG_THRESHOLD &&
          Math.abs(e.clientY - d.y) < DRAG_THRESHOLD
        ) {
          return;
        }
        dragging.current = true;
        setPanning(true);
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      setPan(
        clampPan(
          { x: d.px + (e.clientX - d.x), y: d.py + (e.clientY - d.y) },
          zoom
        )
      );
    },
    [clampPan, zoom]
  );

  const endPan = useCallback(() => {
    drag.current = null;
    dragging.current = false;
    setPanning(false);
  }, []);

  /* Leaving the frame only abandons a press that never became a drag; a live
     drag holds pointer capture, so its events keep arriving here. */
  const onPointerLeave = useCallback(() => {
    if (!dragging.current) endPan();
  }, [endPan]);

  const atHome = Math.abs(zoom - 1) < 0.001 && pan.x === 0 && pan.y === 0;

  return (
    <div
      ref={frameRef}
      className={`scanp${panning ? " scanp--dragging" : ""}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPan}
      onPointerCancel={endPan}
      onPointerLeave={onPointerLeave}
    >
      <div
        className="scanp-cam"
        style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})` }}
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
          onClick={reset}
          disabled={atHome}
          aria-label="Reset zoom and position"
        >
          ⤾
        </button>
      </div>
    </div>
  );
}
