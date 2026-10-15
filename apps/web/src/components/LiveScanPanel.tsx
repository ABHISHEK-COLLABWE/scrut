"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import LiveScanBoard from "./LiveScanBoard";
import type { ReportEvent } from "./ReportBody";

/**
 * The running scan, shown in the dashboard's chart slot.
 *
 * The dashboard is a server component and the scan is a stream, so the two
 * halves of this are split the same way the report splits them: the page
 * decides *that* a scan is running and hands over its id, this subscribes to
 * `/api/scans/<id>/events` and feeds the shared LiveScanBoard in `panel` mode.
 *
 * The endpoint replays the whole transcript before streaming, so opening this
 * mid-scan shows the log so far rather than starting from an empty box.
 *
 * When the run finishes it closes the stream and refreshes the route once —
 * that is what swaps this card back for the severity chart, now including the
 * scan that just landed. Refreshing exactly once matters: the status event can
 * arrive more than once, and a refresh per event would reload the page in a
 * loop for the last second of every scan.
 */
export default function LiveScanPanel({
  scanId,
  sourceName,
  status,
  startedAt,
  findingCount,
}: {
  scanId: string;
  sourceName: string;
  status: string;
  startedAt?: string;
  findingCount: number;
}) {
  const router = useRouter();
  const [events, setEvents] = useState<ReportEvent[]>([]);
  const [live, setLive] = useState(true);
  const finished = useRef(false);

  useEffect(() => {
    const es = new EventSource(`/api/scans/${scanId}/events`);
    setLive(true);

    es.addEventListener("event", (e) => {
      const ev = JSON.parse((e as MessageEvent).data) as ReportEvent;
      setEvents((prev) => [...prev.slice(-200), ev]);
    });

    es.addEventListener("status", (e) => {
      const d = JSON.parse((e as MessageEvent).data) as { status: string };
      if (d.status !== "done" && d.status !== "failed") return;
      es.close();
      setLive(false);
      if (!finished.current) {
        finished.current = true;
        router.refresh();
      }
    });

    es.onerror = () => {
      es.close();
      setLive(false);
    };

    return () => es.close();
  }, [scanId, router]);

  return (
    <LiveScanBoard
      variant="panel"
      sourceName={sourceName}
      status={status}
      events={events}
      findings={[]}
      findingCount={findingCount}
      startedAt={startedAt}
      live={live}
    />
  );
}
