"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import MindMap from "./MindMap";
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
  const { events, push, draining } = usePacedEvents<GraphEventLike>();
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

      // The stream already said the scan is over, but the paced backlog is
      // still playing out on screen. Wait for it to settle before the
      // refresh swaps this card for the findings — the handoff should land
      // after the drawing, not on top of it. The budget keeps a wedged
      // pacer from blocking the refresh forever.
      const settle = async () => {
        const deadline = Date.now() + 25_000;
        while (draining() && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 150));
        }
      };
      void settle().then(() => {
        es.close();
        setLive(false);
        router.refresh();
      });
    });
    es.onerror = () => {
      es.close();
      setLive(false);
    };
    return () => es.close();
  }, [scanId, router]);

  // No `riskScore` while running — the stream does not carry the final
  // score, so the verdict branch keeps its pending stub instead of borrowing
  // a number that is not known yet.
  return (
    <MindMap
      events={events}
      status={status}
      done={status === "done" || !live}
      failed={status === "failed"}
      scanId={scanId}
    />
  );
}
