"use client";

import { useEffect, useState } from "react";
import Icon from "./Icon";
import { phaseFromEvents, SCAN_PHASES } from "./scan-phases";
import type { ExplorerFinding } from "./FindingsExplorer";
import type { ReportEvent } from "./ReportBody";

/**
 * The scan strip: one card that states what is running and how far it has got.
 *
 * Deliberately not a dashboard. There is no throughput chart, no event-rate
 * line and no ring of counters — a scan lasts about half a minute, and two
 * synthetic charts over that window were decoration pretending to be data. What
 * is left is what the reader can act on: the phase the pipeline is in, how long
 * it has run, how many findings have landed, and the event log itself.
 *
 * The log only renders while the scan is live; a finished report shows the
 * transcript once, in its own section, rather than twice.
 */

function elapsed(from: string | undefined, fallbackTs: string | undefined, now: number): string {
  // `startedAt` reaches us as a bare "HH:MM" from the page and the demo, which
  // Date.parse cannot read — so a truthy but unparseable value must fall back
  // too, not only a missing one, or the card reads 0s on every finished scan.
  const parsed = from ? Date.parse(from) : NaN;
  const start = Number.isFinite(parsed)
    ? parsed
    : fallbackTs
      ? Date.parse(fallbackTs)
      : now;
  if (!Number.isFinite(start)) return "0s";
  const secs = Math.max(0, Math.round((now - start) / 1000));
  return `${Math.floor(secs / 60)}m ${String(secs % 60).padStart(2, "0")}s`;
}

export default function LiveScanBoard({
  sourceName,
  status,
  events,
  findings,
  findingCount,
  startedAt,
  live,
  variant = "page",
}: {
  sourceName: string;
  status: string;
  events: ReportEvent[];
  findings: ExplorerFinding[];
  /** Overrides the count when the caller knows it without holding the rows. */
  findingCount?: number;
  startedAt?: string;
  live: boolean;
  /**
   * `panel` fills its container instead of growing: the event log becomes the
   * flexible region and scrolls. Used where the board stands in for another
   * card at a fixed size (the dashboard's severity slot) rather than being the
   * only thing on the page.
   */
  variant?: "page" | "panel";
}) {
  const shell = variant === "panel";
  const count = findingCount ?? findings.length;
  // A one-second tick so elapsed time keeps moving while the stream is quiet —
  // a frozen number reads as a hung scan.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [live]);

  const phase = phaseFromEvents(events);
  const done = !live || status === "done" || status === "failed";
  const label =
    status === "failed" ? "Scan failed" : done ? "Scan complete" : "Scanning";

  return (
    <section
      className={`ref-card min-w-0${shell ? " flex h-full flex-col overflow-hidden" : ""}`}
      aria-label="Scan progress"
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5">
        <span className="flex items-center gap-2 text-[13.5px] font-semibold text-[#fcfcfc]">
          {live ? (
            <span
              className="cursor-blink inline-block h-1.5 w-1.5 rounded-full"
              style={{ background: "var(--color-crit)" }}
              aria-hidden="true"
            />
          ) : (
            <Icon
              name={status === "failed" ? "alert" : "check"}
              size={13}
              className={status === "failed" ? "text-crit" : "text-ok"}
              aria-hidden="true"
            />
          )}
          {label}
        </span>

        <span className="max-w-[36ch] truncate text-[13px] text-[#a1a1a1]">
          {sourceName}
        </span>

        <span className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-[#a1a1a1]">
          <span>{elapsed(startedAt, events[0]?.ts, now)} elapsed</span>
          <span>{events.length} events</span>
          <span>
            {count} {count === 1 ? "finding" : "findings"}
          </span>
        </span>
      </div>

      <ol className="scan-stepper border-t border-white/10 px-5 py-3.5" aria-label="Scan phases">
        {SCAN_PHASES.map((name, i) => {
          const state = done || i < phase ? "done" : i === phase ? "active" : "todo";
          return (
            <li
              key={name}
              className="scan-step"
              data-state={state}
              aria-current={state === "active" ? "step" : undefined}
            >
              <span className={`scan-dot${state === "active" && live ? " scan-dot-live" : ""}`}>
                {state === "done" && <Icon name="check" size={9} aria-hidden="true" />}
              </span>
              <span className="scan-step-label">{name}</span>
            </li>
          );
        })}
      </ol>

      {live && (
        <details
          open
          className={`border-t border-white/10${shell ? " flex min-h-0 flex-1 flex-col" : ""}`}
        >
          <summary className="flex cursor-pointer list-none items-center justify-between px-5 py-3 text-[13px] text-[#a1a1a1]">
            Live event log
            <span className="flex items-center gap-2">
              {events.length} events
              <Icon name="chevron-down" size={13} aria-hidden="true" />
            </span>
          </summary>
          <ol
            className={`max-h-[var(--log-h)] space-y-1 overflow-y-auto px-5 pb-4${
              shell ? " min-h-0 flex-1" : ""
            }`}
          >
            {events.length === 0 && (
              <li className="text-[12.5px] text-[#6e6e6e]">Waiting for the first event…</li>
            )}
            {events
              .slice(-40)
              .reverse()
              .map((e, i) => (
                <li key={`${e.ts}-${i}`} className="flex gap-2.5 text-[12.5px] leading-snug">
                  <span className="shrink-0 font-mono text-[11px] text-[#6e6e6e]">
                    {e.agent}
                  </span>
                  <span
                    className="min-w-0 flex-1"
                    style={{
                      color:
                        e.level === "error"
                          ? "#ff6466"
                          : e.level === "warn"
                            ? "#ff9900"
                            : "#a1a1a1",
                    }}
                  >
                    {e.message}
                  </span>
                </li>
              ))}
          </ol>
        </details>
      )}
    </section>
  );
}
