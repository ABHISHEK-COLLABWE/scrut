"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Event-stream pacing for the live consumers of `/api/scans/<id>/events`.
 *
 * The endpoint replays the whole transcript before streaming, so a page
 * opened mid-scan — or after the scan already finished server-side —
 * receives everything that already happened as one burst. Rendered raw,
 * a burst makes the mind map stamp itself into existence: the reader sees
 * a finished drawing rather than a scan being worked. This hook spaces the
 * backlog out again before it reaches the tree: old events re-arrive at a
 * drawing pace, while genuinely live events feed in as the stream delivers
 * them (they queue behind the backlog so the chronology stays honest).
 *
 * The delay adapts to how far behind the reader is. A deep backlog replays
 * briskly so a late-opened scan still settles within seconds; a short
 * trickle plays slowly so each finding feels discovered rather than
 * delivered.
 *
 * `flush()` fast-forwards the backlog. When the stream's terminal status
 * arrives the drawing already knows how the scan ends — there is no reason
 * to keep playing the remaining beats at the lazy drawing pace, which is
 * what used to hold the completion hand-off for seconds after the scan was
 * already done (a deep replay at 320ms/node read as "the graph does not
 * respond when the scan finishes"). Flush keeps the order honest; it only
 * shortens the beats from now on.
 */
export function usePacedEvents<E>(): {
  /** Events that have been applied to the UI so far, oldest first. */
  events: E[];
  /** Hand an incoming stream event to the pacer. */
  push: (ev: E) => void;
  /** True while there is still backlog (or a scheduled beat) to play out. */
  draining: () => boolean;
  /**
   * Fast-forward the backlog (see the header): the remaining beats play at
   * the brisk end of the scale. Called once the stream's terminal status
   * has been seen.
   */
  flush: () => void;
} {
  const [events, setEvents] = useState<E[]>([]);
  const queue = useRef<E[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fast = useRef(false);

  const drain = useCallback(() => {
    timer.current = null;
    const next = queue.current.shift();
    if (next === undefined) return;
    // Same 400-event window the direct append used, so the cap behaviour
    // of the transcript and the graph stays identical to before pacing.
    setEvents((prev) => [...prev.slice(-400), next]);
    const depth = queue.current.length;
    const delay = fast.current ? 40 : depth > 150 ? 40 : depth > 60 ? 70 : depth > 12 ? 180 : 320;
    timer.current = depth > 0 ? setTimeout(drain, delay) : null;
    // The next beat (and the caller's drain-wait loop) reads timer.current
    // after this returns, so the assignment above must be the last write.
  }, []);

  const push = useCallback((ev: E) => {
    queue.current.push(ev);
    if (timer.current === null) drain();
  }, []);

  const flush = useCallback(() => {
    fast.current = true;
    // A beat is already scheduled: pull it forward so the fast pace starts
    // now instead of after the currently-pending (slow) beat fires.
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = setTimeout(drain, 40);
    }
  }, [drain]);

  const draining = useCallback(
    () => queue.current.length > 0 || timer.current !== null,
    []
  );

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
    },
    []
  );

  return { events, push, draining, flush };
}
