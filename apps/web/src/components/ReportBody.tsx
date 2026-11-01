"use client";

import Link from "next/link";
import type { ExplorerFinding } from "./FindingsExplorer";
import Icon from "./Icon";
import ReferenceShell from "./ReferenceShell";
import MindMap from "./MindMap";
import ProcessPanel from "./ProcessPanel";
import type { PresenceRecommendation } from "@/lib/presence";
import type { GraphEventLike } from "@/lib/scan-graph";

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

/**
 * The scan page: the discovery map, full bleed.
 *
 * Every state of a scan — queued, running, finished, failed — is the same
 * view: the map drawing itself, spanning the viewport. The report no longer
 * takes over with a page of stacked sections when the run completes; the
 * verdict lives on the map's own verdict pill, each finding is drawn as a
 * pill, and clicking any pill opens the dossier (severity, what/why/fix,
 * exploit path, corroboration, copyable fix prompt). The transcript stays in
 * the map's own drawer behind the "View transcript" button.
 *
 * Props the old report layout needed (`findings`, `panel`, `presence`,
 * `summary`, `error`, `withGraph`, `footer`) stay accepted so the callers
 * can stream in without reshaping their state flow — they simply do not
 * render anywhere anymore. The graph is the whole read-out.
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

  // The transcript rides along as a prop-shaped node; the map's drawer owns
  // when it is shown. Same logline markup the finished report's transcript
  // used, already restyled for the drawer by the mm-* classes.
  const transcript =
    props.events.length > 0 ? (
      <section aria-label="Scan transcript">
        <div className="mb-2 flex items-center justify-between">
          <span className="mm-kicker">
            <span className="mm-kicker-num">(02)</span> transcript
          </span>
          <span className="font-mono text-[10.5px] text-[#8B92A0]">
            {props.events.length} events
          </span>
        </div>
        <div>
          {props.events.map((e, i) => (
            <p key={i} className={`mm-line mm-lv-${e.level}`}>
              <span className="mm-line-ts">{e.ts.length >= 19 ? e.ts.slice(11, 19) : e.ts}</span>
              <span className="mm-line-agent">{e.agent}</span>
              <span className="mm-line-msg">{e.message}</span>
            </p>
          ))}
        </div>
      </section>
    ) : undefined;

  // The bar reads end to end: brand → project → the scan's state word → the
  // two actions. The map's old overhead strip retired with this move, so the
  // canvas answers with its full height.
  return (
    <ReferenceShell
      title={props.sourceName}
      fill
      liveline={
        props.status === "failed" ? "failed" : props.status === "done" ? "done" : "live"
      }
      actions={
        <Link href="/dashboard" className="ref-navbtn ref-navbtn-ghost">
          <Icon name="arrow-left" size={12} aria-hidden="true" />
          Dashboard
        </Link>
      }
    >
      {/* One section on the page: the scan discovery map. `fill` pins the
          shell to the viewport and hands the leftover height down; the card
          fills it and the map scrolls inside its own canvas. ProcessPanel is
          the mirofish-style stage around the map: the dot grid lives on the
          map itself; this frame adds the camera (wheel = zoom, drag = pan)
          and the precision HUD. */}
      <section
        className="ref-card relative min-h-0 min-w-0 flex-1 overflow-hidden"
        aria-label="Scan discovery map"
      >
        <ProcessPanel>
          <MindMap
            events={props.events as GraphEventLike[]}
            status={props.status}
            done={done}
            failed={props.status === "failed"}
            riskScore={props.riskScore}
            transcript={transcript}
            scanId={props.scanId}
          />
        </ProcessPanel>
      </section>
    </ReferenceShell>
  );
}
