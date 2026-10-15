"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import ReportBody, { type ReportEvent } from "@/components/ReportBody";
import type { ExplorerFinding } from "@/components/FindingsExplorer";
import {
  DEMO_FINDINGS,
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

/**
 * The order findings materialise in, keyed to the transcript events that
 * confirm them (gitleaks → secret, eslint-security → injection/xss/disclosure,
 * malware-lens → eval payload, RT-01 → the two runtime confirmations).
 */
const REVEAL_ORDER = ["f2", "f5", "f6", "f3", "f7", "f1", "f4"];

export default function DemoScan() {
  const [events, setEvents] = useState<ReportEvent[]>([]);
  const [done, setDone] = useState(false);
  const [findings, setFindings] = useState<ExplorerFinding[]>([]);
  // Captured once — re-deriving per render lets the start time drift forward.
  const [startedAt] = useState(() => new Date().toISOString().slice(11, 16));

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
      setEvents((prev) => [
        ...prev,
        { ts: new Date().toISOString(), agent: s.agent, level: s.level, message: s.message },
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

  // Findings appear exactly when the transcript line that confirms them
  // lands: gitleaks → key, eslint-security → sql+xss, eval error →
  // disclosure, malware-lens → payload, RT-01 confirmations → bypass + DoS.
  const len = events.length;
  const revealed = useMemo(() => {
    const byId = new Map(DEMO_FINDINGS.map((f) => [f.id, f]));
    return REVEAL_ORDER.map((id) => byId.get(id)).filter((f) => f != null);
  }, []);
  const visibleCount =
    len >= 13 ? 7 : len >= 11 ? 6 : len >= 7 ? 5 : len >= 4 ? 3 : len >= 3 ? 1 : 0;

  return (
    <ReportBody
      sourceName={DEMO_TARGET}
      status={done ? "done" : "running"}
      riskScore={done ? DEMO_RISK : null}
      summary={done ? DEMO_SUMMARY : null}
      error={null}
      findings={done ? findings : revealed.slice(0, visibleCount)}
      events={events}
      live={!done}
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
              <Link href="/scan/new" className="btn btn-primary">
                Scan your project
              </Link>
              <Link href="/dashboard" className="btn btn-ghost">
                View dashboard
              </Link>
            </div>
          </section>
        ) : null
      }
    />
  );
}
