"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import MindMap from "./MindMap";
import ProcessPanel from "./ProcessPanel";
import { usePacedEvents } from "@/lib/use-paced-events";
import type { GraphEventLike } from "@/lib/scan-graph";

/**
 * The running scan, shown in the dashboard's centerpiece slot.
 *
 * The dashboard is a server component and the scan is a stream, so the two
 * halves of this are split the same way the report's are: the page decides
 * *that* a scan is running and hands over its id and status, this subscribes
 * to `/api/scans/<id>/events` and feeds the shared <MindMap />. The endpoint
 * replays the whole transcript before streaming, so opening this mid-scan
 * restores the map rather than starting from a project pill with no branches.
 *
 * No `transcript` prop is passed on purpose: the dashboard card has no raw
 * events section to hand over, and the map hides its "View transcript"
 * button when the slot is empty rather than linking into a drawer that does
 * not exist here.
 *
 * When the run finishes the stream closes and the route refreshes once —
 * that is what swaps this card back for the findings, now including the scan
 * that just landed. Exactly once matters: the status event can arrive more
 * than once, and a refresh per event would reload the page in a loop.
 */
export default function LiveScanGraph({
  scanId,
  status,
}: {
  scanId: string;
  status: string;
}) {
  const router = useRouter();
  // Paced like the report page: the endpoint replays the transcript as one
  // burst, and the pacer spaces it back out so the map is drawn while the
  // scan is being worked rather than stamped in all at once.
  const { events, push, draining, flush } = usePacedEvents<GraphEventLike>();
  const [live, setLive] = useState(true);
  const finished = useRef(false);

  useEffect(() => {
    const es = new EventSource(`/api/scans/${scanId}/events`);
    es.addEventListener("event", (e) => {
      const ev = JSON.parse((e as MessageEvent).data) as GraphEventLike;
      push(ev);
    });
    es.addEventListener("status", (e) => {
      const d = JSON.parse((e as MessageEvent).data) as { status: string };
      if (d.status !== "done" && d.status !== "failed") return;
      // Exactly once matters: the status event can arrive more than once,
      // and both the drain-wait and the refresh below would otherwise run
      // per event.
      if (finished.current) return;
      finished.current = true;

      // The stream said the scan is over — close the closing sequence out
      // immediately, so "done" is felt at once, and let the hand-off only
      // wait for the drawing:
      //   1. fast-forward the paced backlog (a deep replay used to hold
      //      the swap ~10s past the scan's actual end);
      //   2. close the stream NOW — the endpoint ends it right after this
      //      event, and without this the browser's auto-reconnect would
      //      replay the whole transcript a second time into the pacer;
      //   3. flip `live` so the verdict styling lands with the last drawn
      //      nodes; then the refresh swaps in the findings.
      flush();
      es.close();
      setLive(false);
      const settle = async () => {
        const deadline = Date.now() + 25_000;
        while (draining() && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 150));
        }
      };
      void settle().then(() => {
        router.refresh();
      });
    });
    es.onerror = () => {
      // EventSource retries on its own: a transient drop (serverless stream
      // recycled, one lost heartbeat, a proxy blip) replays the gap on
      // reconnect. Closing here defeated that and killed the live view
      // mid-scan — `!live` below flips the map to its finished state while
      // the scan is still running, which read as "the graph froze". Only a
      // fatal stop (the scan row is gone, or the session expired and the
      // endpoint now 404s) ends the feed.
      if (es.readyState === EventSource.CLOSED) setLive(false);
    };
    return () => es.close();
  }, [scanId, router]);

  // No `riskScore` while running — the stream does not carry the final
  // score, so the verdict branch keeps its pending stub instead of borrowing
  // a number that is not known yet.
  return (
    <ProcessPanel>
      <MindMap
        events={events}
        status={status}
        done={status === "done" || !live}
        failed={status === "failed"}
        scanId={scanId}
      />
    </ProcessPanel>
  );
}
