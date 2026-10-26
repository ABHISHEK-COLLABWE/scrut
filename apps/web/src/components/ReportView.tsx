"use client";

import { useEffect, useState } from "react";
import ReportBody, { type ReportEvent } from "./ReportBody";
import { usePacedEvents } from "@/lib/use-paced-events";
import type { ExplorerFinding } from "./FindingsExplorer";
import type { PresenceRecommendation } from "@/lib/presence";

/**
 * Live scan report. Owns the event-stream state and hands everything to the
 * shared ReportBody so the live view and the demo render identically.
 *
 * Findings come from the summary endpoint once the scan finishes rather than
 * being patched in from the stream: the stream carries progress events, the
 * summary carries the report.
 */
export default function ReportView(props: {
  scanId: string;
  sourceName: string;
  initialStatus: string;
  initialRiskScore: number | null;
  initialSummary: string | null;
  initialError: string | null;
  initialFindings: ExplorerFinding[];
  initialPanel?: string[];
  initialPresence?: PresenceRecommendation[];
  startedAt?: string;
  duration?: string;
}) {
  // The event stream is paced, not appended raw: the events endpoint sends
  // the whole transcript as one burst, and the pacer re-arrives it at a
  // drawing pace so the map is drawn while the scan is being worked instead
  // of stamping into existence. See lib/use-paced-events.ts.
  const { events, push, draining } = usePacedEvents<ReportEvent>();
  const [status, setStatus] = useState(props.initialStatus);
  const [riskScore, setRiskScore] = useState<number | null>(props.initialRiskScore);
  const [summary, setSummary] = useState<string | null>(props.initialSummary);
  const [error, setError] = useState<string | null>(props.initialError);
  const [findings, setFindings] = useState<ExplorerFinding[]>(props.initialFindings);
  const [live, setLive] = useState(false);
  const [duration, setDuration] = useState(props.duration);
  const [panel, setPanel] = useState<string[]>(props.initialPanel ?? []);
  const [presence, setPresence] = useState<PresenceRecommendation[]>(props.initialPresence ?? []);

  const finished = status === "done" || status === "failed";

  useEffect(() => {
    // Opened for finished scans too: the endpoint replays the whole transcript
    // and then closes, which is what lets the board stay on screen after the
    // run instead of emptying itself. Keyed on scanId alone — re-running this
    // when `finished` flips would replay every event a second time.
    const es = new EventSource(`/api/scans/${props.scanId}/events`);
    setLive(true);

    es.addEventListener("event", (e) => {
      const ev = JSON.parse((e as MessageEvent).data) as ReportEvent;
      push(ev);
    });

    es.addEventListener("status", (e) => {
      const d = JSON.parse((e as MessageEvent).data) as {
        status: string;
        riskScore?: number | null;
        verdictSummary?: string | null;
        error?: string | null;
      };
      if (d.status !== "done" && d.status !== "failed") return;

      // The status event lands right after the replay burst, while the
      // pacer is still playing it out. Hold the handoff until the backlog
      // drains so the page flips to the finished report when the drawing
      // settles — not mid-drawing. The budget keeps a wedged pacer from
      // parking the page forever; a fast-drained backlog passes straight
      // through.
      const settle = async () => {
        const deadline = Date.now() + 25_000;
        while (draining() && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 150));
        }
      };
      void settle().then(() => {
        es.close();
        setLive(false);
        if (d.riskScore != null) setRiskScore(d.riskScore);
        if (d.verdictSummary) setSummary(d.verdictSummary);
        if (d.error) setError(d.error);
        setStatus(d.status);

        void fetch(`/api/scan-summary/${props.scanId}`)
          .then((r) => (r.ok ? r.json() : null))
          .then(
            (
              data:
                | {
                    findings?: ExplorerFinding[];
                    riskScore?: number;
                    verdictSummary?: string;
                    finishedAt?: string | null;
                    panel?: string[];
                    presence?: PresenceRecommendation[];
                  }
                | null
            ) => {
              if (!data) return;
              if (data.findings) setFindings(data.findings);
              if (data.riskScore != null) setRiskScore(data.riskScore);
              if (data.verdictSummary) setSummary(data.verdictSummary);
              // A live scan starts with no panel recorded, so this is where the
              // agreement line first becomes available to the reader.
              if (data.panel) setPanel(data.panel);
              // Same for the presence audit: it lands with the final summary.
              if (data.presence) setPresence(data.presence);
              setDuration((prev) => prev ?? "complete");
            }
          );
      });
    });

    es.onerror = () => {
      es.close();
      setLive(false);
    };

    return () => es.close();
  }, [props.scanId]);

  return (
    <ReportBody
      sourceName={props.sourceName}
      status={status}
      riskScore={riskScore}
      summary={summary}
      error={error}
      findings={findings}
      events={events}
      live={live}
      scanId={props.scanId}
      withGraph
      panelCount={panel.length}
      panel={panel}
      presence={presence}
      startedAt={props.startedAt}
      duration={duration}
    />
  );
}
