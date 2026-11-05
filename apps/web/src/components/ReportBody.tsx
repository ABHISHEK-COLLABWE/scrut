"use client";

import { useEffect, useMemo, useState } from "react";
import type { ExplorerFinding } from "./FindingsExplorer";
import ReferenceShell from "./ReferenceShell";
import DashboardCta from "./DashboardCta";
import MindMap from "./MindMap";
import ProcessPanel from "./ProcessPanel";
import ScanRail from "./ScanRail";
import { scanGraphFromEvents, type GraphEventLike } from "@/lib/scan-graph";
import type { PresenceRecommendation } from "@/lib/presence";

export interface ReportEvent {
  ts: string;
  agent: string;
  level: string;
  message: string;
  /**
   * Structured `graph-*` payloads (the mind map's feed) ride the same rows.
   * Type-optional: the type stays honest for producers that do not set one.
   */
  meta?: unknown;
}

type View = "map" | "split";

/**
 * The scan page: the discovery map on the left, the run's live feed on the
 * right.
 *
 * Every state of a scan — queued, running, finished, failed — is the same
 * view: the map drawing itself and the transcript streaming beside it. The
 * verdict lives on the map's own verdict pill, each finding is drawn as a
 * pill, and clicking any pill opens the dossier (severity, what/why/fix,
 * exploit path, corroboration, copyable fix prompt).
 *
 * The split follows the reference process console: the canvas is the subject,
 * the rail narrates it — the completion gauge, then the raw transcript pinned
 * beneath it, following the newest line until the reader scrolls back. The
 * Map / Split switch (canvas corner) lets the reader give either half the
 * width without leaving the page; on a phone the two halves stack, so the
 * transcript stays reachable without a third view to switch to.
 *
 * Props the old report layout needed (`findings`, `panel`, `presence`,
 * `summary`, `error`, `withGraph`, `footer`) stay accepted so the callers
 * can stream in without reshaping their state flow — they simply do not
 * render anywhere anymore. The map and the feed are the whole read-out.
 */
export default function ReportBody(props: {
  sourceName: string;
  status: string;
  riskScore: number | null;
  summary: string | null;
  error: string | null;
  findings: ExplorerFinding[];
  events: ReportEvent[];
  /** The scan's id — scopes the map's per-scan session flags. */
  scanId?: string;
  live: boolean;
  startedAt?: string;
  duration?: string;
  engine?: string;
  panelCount?: number;
  panel?: string[];
  presence?: PresenceRecommendation[];
  footer?: React.ReactNode;
  withGraph?: boolean;
}) {
  const done = props.status === "done" || props.status === "failed";

  // Same fold the map runs: the rail's phases and totals are read from the
  // transcript's own `graph-*` events, so both halves agree by construction.
  const graph = useMemo(
    () => scanGraphFromEvents(props.events as GraphEventLike[]),
    [props.events]
  );

  const [view, setView] = useState<View>("split");
  /* A phone has no room for two columns: the halves stack there instead, so
     Split is not a choice the reader gets. The effect (not the initial state)
     keeps SSR hydration honest. Same rule on resize — Split collapses to the
     stacked layout, so it must not stay the pressed (and invisible) choice. */
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 1023px)");
    const settle = (isNarrow: boolean) => {
      setNarrow(isNarrow);
      if (isNarrow) setView("map");
    };
    settle(mq.matches);
    const onChange = (e: MediaQueryListEvent) => settle(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  const viewSwitch = (
    <div className="scan-view" role="group" aria-label="Scan view">
      {(
        [
          ["map", "Map"],
          ["split", "Split"],
        ] as const
      ).map(([v, label]) => (
        <button
          key={v}
          type="button"
          className={`scan-view-btn${view === v ? " scan-view-btn-on" : ""}`}
          aria-pressed={view === v}
          onClick={() => setView(v)}
        >
          {label}
        </button>
      ))}
    </div>
  );

  // The bar carries the brand and nothing else — the run's only exit is the
  // dashboard CTA the rail shows once the scan lands.
  return (
    <ReferenceShell fill>
      {/* The split: the map and the live feed share the page below the bar,
          edge to edge. The shell owns the paper and dot ground; the rail is
          its own instrument column with a hairline between. Below 1024px the
          two halves stack — map on top, rail underneath. */}
      <section
        className="scan-split relative min-h-0 min-w-0 flex-1 overflow-hidden"
        aria-label="Scan discovery map and live feed"
      >
        <div className="scan-split-row">
          <div className="scan-split-canvas">
            <ProcessPanel>
              <MindMap
                events={props.events as GraphEventLike[]}
                status={props.status}
                done={done}
                failed={props.status === "failed"}
                riskScore={props.riskScore}
                scanId={props.scanId}
              />
            </ProcessPanel>
          </div>

          {(narrow || view !== "map") && (
            <div className="scan-split-rail">
              <ScanRail
                events={props.events}
                status={props.status}
                graph={graph}
                sourceName={props.sourceName}
              />
            </div>
          )}
        </div>

        {/* Floating on the canvas corner, like the reference console's tabs.
            Hidden below 1024px, where the halves stack and there is only one
            view to be in. */}
        <div className="scan-view-float">{viewSwitch}</div>

        {/* Map hides the rail, so the finished run's dashboard door would
            vanish with it. Float the same control on the canvas's right end,
            above the zoom HUD and the guide bot that share that corner. On a
            phone the rail is always in the stack, so its own CTA row already
            covers it. */}
        {!narrow && view === "map" && done && (
          <div className="scan-cta-float">
            <DashboardCta />
          </div>
        )}
      </section>
    </ReferenceShell>
  );
}
