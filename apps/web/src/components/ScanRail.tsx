"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import DashboardCta from "./DashboardCta";
import Icon from "./Icon";
import ScanDisclaimer from "./ScanDisclaimer";
import type { ScanGraphState } from "@/lib/scan-graph";

/**
 * The scan's second half: what the run is doing, spoken in real time.
 *
 * Mirofish's process page pairs the graph with a column of phase cards and a
 * terminal pinned to its bottom. The same reading order works here: the map
 * answers "what did it find", this rail answers "what is it doing right now" —
 * completion at the top, the raw transcript filling the rest, scrolling itself
 * as lines land. Two cards only: the scanning gauge and the live log.
 */

export interface FeedEvent {
  ts: string;
  agent: string;
  level: string;
  message: string;
}

type PhaseState = "done" | "live" | "queued" | "skipped";

const PHASES = [
  { id: "b-recon", label: "Asset mapping" },
  { id: "b-scan", label: "Static analysis" },
  { id: "b-red", label: "AI red team" },
  { id: "b-pres", label: "Web presence" },
  { id: "b-verdict", label: "Verdict" },
] as const;

/**
 * How much of the run each phase is worth. The red team is the long pole, the
 * verdict is a formality, and the rest splits the difference — so the bar moves
 * where the time goes instead of ticking five equal notches.
 */
const WEIGHTS = [16, 22, 30, 18, 14];

/**
 * Progress inside the running phase, from whatever the graph already holds.
 * Coarse on purpose: a count only becomes a ratio when the run has told us the
 * total, and an unmeasured phase must not fake precision.
 */
function phaseFractions(graph: ScanGraphState): number[] {
  const ratio = (have: number, total: number) =>
    total > 0 ? Math.min(1, have / total) : have > 0 ? 0.5 : 0;
  return [
    ratio(graph.files.length, graph.filesTotal),
    ratio(graph.candidates.length, graph.candidatesTotal),
    graph.findingsTotal > 0
      ? ratio(graph.findings.length, graph.findingsTotal)
      : graph.analyst
        ? 0.6
        : graph.findings.length > 0
          ? 0.3
          : 0,
    graph.presence.length > 0 ? 0.85 : 0,
    0,
  ];
}

/**
 * Phase states from what the graph actually holds. The first phase still
 * missing its data is the one running; everything behind it is queued, so the
 * rail reads top-down like the pipeline runs. Once the scan ends, a phase
 * with no data was skipped (a live target has no source to scan, a clean run
 * has no findings) rather than quietly "done".
 */
function phaseStates(graph: ScanGraphState, status: string): PhaseState[] {
  const ended = status === "done" || status === "failed";
  const has = [
    graph.files.length > 0,
    graph.candidates.length > 0,
    graph.findings.length > 0 || Boolean(graph.analyst),
    graph.presence.length > 0,
    ended,
  ];
  let liveTaken = false;
  return has.map((done): PhaseState => {
    if (done) return "done";
    if (ended) return "skipped";
    if (!liveTaken) {
      liveTaken = true;
      return "live";
    }
    return "queued";
  });
}

export default function ScanRail({
  events,
  status,
  graph,
  sourceName,
}: {
  events: FeedEvent[];
  status: string;
  graph: ScanGraphState;
  /** The project under the lens — the rail's heading names it. */
  sourceName: string;
}) {
  const done = status === "done";
  const failed = status === "failed";
  const live = !done && !failed;
  const phase = useMemo(() => phaseStates(graph, status), [graph, status]);
  const fraction = useMemo(() => phaseFractions(graph), [graph]);

  /* Completed work plus the share of the running phase the graph can prove.
     Capped at 99 while live: the last percent belongs to the verdict event,
     not to a guess. */
  const progress = useMemo(() => {
    if (done) return 100;
    let p = 0;
    phase.forEach((state, i) => {
      if (state === "done") p += WEIGHTS[i] ?? 0;
      else if (state === "live") p += (WEIGHTS[i] ?? 0) * (fraction[i] ?? 0);
    });
    return Math.min(99, Math.round(p));
  }, [phase, fraction, done]);

  const liveIdx = phase.indexOf("live");
  const liveLabel = liveIdx >= 0 ? PHASES[liveIdx]?.label.toLowerCase() : null;
  const progressCap = done
    ? "all done"
    : failed
      ? "stopped early"
      : liveLabel
        ? `now: ${liveLabel}`
        : "warming up";

  /* Auto-follow: the feed sticks to the newest line until the reader scrolls
     up to read something — then it stays put and offers the way back. */
  const listRef = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);

  useEffect(() => {
    const el = listRef.current;
    if (!el || !follow) return;
    el.scrollTop = el.scrollHeight;
  }, [events.length, follow]);

  function onScroll() {
    const el = listRef.current;
    if (!el) return;
    setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 24);
  }

  function jumpToLatest() {
    setFollow(true);
    const el = listRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }

  return (
    <aside className="scan-rail" aria-label="Live scan feed">
      <header className="scan-rail-head">
        <h2 className="scan-rail-heading" title={sourceName}>
          <span className="scan-rail-project">{sourceName}</span>
          <span className="scan-rail-task">
            {done ? "scan completed" : "scans onboarding"}
            <span
              className={`scan-dots${done ? " scan-dots-done" : ""}`}
              aria-hidden="true"
            >
              <span />
              <span />
              <span />
            </span>
          </span>
        </h2>
        <span
          className={`scan-chip ${
            failed ? "scan-chip-failed" : done ? "scan-chip-done" : "scan-chip-live"
          }`}
          role="status"
        >
          <span className="scan-chip-dot" aria-hidden="true" />
          {failed ? "failed" : done ? "all done" : "live"}
        </span>
      </header>

      {/* The caveat rides with the run: live, it explains what the map is
          drawing; after, it stands next to the findings it applies to. */}
      <ScanDisclaimer />

      <div className={`scan-bento${done ? " scan-bento-done" : ""}`}>
        <section className="scan-card scan-progress" aria-label="Scan progress">
          <div className="scan-progress-top">
            <span className="scan-progress-v">
              {progress}
              <small>%</small>
            </span>
            <span
              className={`scan-progress-cap${
                failed ? " scan-progress-cap-failed" : ""
              }`}
            >
              {progressCap}
            </span>
          </div>
          <div
            className="scan-progress-track"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress}
            aria-label="Scan completion"
          >
            <span
              className={`scan-progress-fill${done ? " is-done" : ""}${
                failed ? " is-failed" : ""
              }`}
              style={{ width: `${progress}%` }}
            />
          </div>
        </section>

        <section className="scan-card scan-console" aria-label="Scan transcript">
          <header className="scan-console-head">
            <span>live log</span>
            <span className="scan-console-count">
              {events.length} {events.length === 1 ? "line" : "lines"}
            </span>
          </header>

          <div
            ref={listRef}
            className="scan-term"
            role="log"
            onScroll={onScroll}
          >
            {events.length === 0 ? (
              <p className="scan-empty">
                <span className="scan-empty-dot" aria-hidden="true" />
                Hang tight — the first line is on its way…
              </p>
            ) : (
              events.map((e, i) => (
                <p key={i} className={`scan-line scan-lv-${e.level}`}>
                  <span className="scan-line-ts">{e.ts.length >= 19 ? e.ts.slice(11, 19) : e.ts}</span>
                  <span className="scan-line-agent">{e.agent}</span>
                  <span className="scan-line-msg">{e.message}</span>
                </p>
              ))
            )}
          </div>

          {/* While the log streams, this floating slot offers the way back to
              the newest line after the reader scrolls up to read something. */}
          {!follow && events.length > 0 && (
            <button type="button" className="scan-jump" onClick={jumpToLatest}>
              Back to latest
              <Icon name="arrow-down" size={11} aria-hidden="true" />
            </button>
          )}

          {live && (
            <span className="scan-caret" aria-hidden="true">
              <span />
            </span>
          )}
        </section>

        {/* The run's exit. It hangs under the log so the transcript stays the
            tallest thing on the rail; the bento keeps it clear of the guide
            bot's launcher. In Map view the rail is not rendered, so the same
            control floats on the canvas instead — see ReportBody. */}
        {done && <DashboardCta />}
      </div>
    </aside>
  );
}
