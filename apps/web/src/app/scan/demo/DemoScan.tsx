"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import ReportBody, { type ReportEvent } from "@/components/ReportBody";
import type { ExplorerFinding } from "@/components/FindingsExplorer";
import type { GraphMeta } from "@/lib/scan-graph";
import {
  DEMO_FINDINGS,
  DEMO_GRAPH_META,
  DEMO_PANEL,
  DEMO_PRESENCE,
  DEMO_RISK,
  DEMO_STEPS,
  DEMO_SUMMARY,
  DEMO_TARGET,
} from "@/lib/demo-data";

/**
 * Replays a scan of the deliberately vulnerable sample app, then reveals the
 * findings. Rendered through ReportBody — the same component a real scan uses,
 * including the scanning console — so the demo can never show something the
 * product won't.
 */

/** Step index (0-based) → the graph payload that step's event row carries. */
const META_BY_STEP = new Map<number, GraphMeta>(
  DEMO_GRAPH_META.map((g) => [g.at, g.meta]),
);

export default function DemoScan() {
  const [events, setEvents] = useState<ReportEvent[]>([]);
  const [done, setDone] = useState(false);
  const [findings, setFindings] = useState<ExplorerFinding[]>([]);
  // Captured post-mount, not at first render — re-deriving per render lets the
  // start time drift forward, and stamping it during first render means SSR
  // and hydration each cut their own clock: straddle a minute boundary and
  // React regenerates the tree (the hydration-mismatch class).
  const [startedAt, setStartedAt] = useState<string | undefined>(undefined);
  useEffect(() => {
    setStartedAt(new Date().toISOString().slice(11, 16));
  }, []);
  useEffect(() => {
    // Screenshot / QA hook: ?instant=1 renders the finished report with no
    // timers at all. Background tabs throttle setTimeout to 1s+, so the replay
    // can stall indefinitely while hidden — this makes the completed layout
    // capturable and measurable regardless.
    if (new URLSearchParams(window.location.search).get("instant") === "1") {
      const base = Date.now() - DEMO_STEPS.length * 1000;
      setEvents(
        DEMO_STEPS.map((s, i) => ({
          ts: new Date(base + i * 1000).toISOString(),
          agent: s.agent,
          level: s.level,
          message: s.message,
          meta: META_BY_STEP.get(i),
        })),
      );
      setFindings(DEMO_FINDINGS);
      setDone(true);
      return;
    }

    let cancelled = false;
    let index = 0;
    let timer: ReturnType<typeof setTimeout>;

    function step() {
      if (cancelled || index >= DEMO_STEPS.length) return;
      const s = DEMO_STEPS[index]!;
      // Capture the step index: the setEvents updater runs during the next
      // render, after `index++` below — reading `index` there would attach
      // this step's graph payload to the following step.
      const at = index;
      setEvents((prev) => [
        ...prev,
        {
          ts: new Date().toISOString(),
          agent: s.agent,
          level: s.level,
          message: s.message,
          meta: META_BY_STEP.get(at),
        },
      ]);
      index++;

      if (index < DEMO_STEPS.length) {
        timer = setTimeout(step, s.wait);
      } else {
        timer = setTimeout(() => {
          if (cancelled) return;
          setFindings(DEMO_FINDINGS);
          setDone(true);
        }, 400);
      }
    }

    timer = setTimeout(step, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  // Findings appear exactly when the transcript line that proves them lands.
  // The reveal order is no longer a separate list keyed by hand-tuned length
  // thresholds — it is the same graph-finding stream the mind map reads, so
  // the board, the map and the story cannot drift apart.
  const len = events.length;
  const visibleFindings = useMemo(() => {
    const byId = new Map(DEMO_FINDINGS.map((f) => [f.id, f]));
    return DEMO_GRAPH_META
      .filter((g) => g.at < len && g.meta.kind === "graph-finding")
      .map((g) => byId.get((g.meta as { finding: { id: string } }).finding.id))
      .filter((f): f is ExplorerFinding => f != null);
  }, [len]);

  return (
    <ReportBody
      sourceName={DEMO_TARGET}
      status={done ? "done" : "running"}
      riskScore={done ? DEMO_RISK : null}
      summary={done ? DEMO_SUMMARY : null}
      error={null}
      findings={done ? findings : visibleFindings}
      events={events}
      live={!done}
      withGraph
      panelCount={done ? DEMO_PANEL.length : 0}
      panel={[]}
      presence={done ? DEMO_PRESENCE : []}
      startedAt={startedAt}
      duration={done ? "0m 12s" : undefined}
      engine="demo corpus"
      footer={
        done ? (
          <section className="panel flex flex-wrap items-center justify-between gap-4 p-4">
            <div>
              <p className="font-display text-[15px] font-semibold">
                This is a real report from a deliberately vulnerable sample app.
              </p>
              <p className="mt-0.5 font-mono text-[11.5px] text-mist">
                your own project takes about 30 seconds
              </p>
            </div>
            <div className="flex gap-2">
              <Link href="/#pricing" className="btn btn-primary">
                Get Pro — scan your project
              </Link>
            </div>
          </section>
        ) : null
      }
    />
  );
}
