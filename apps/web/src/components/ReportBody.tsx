import Icon from "./Icon";
import Panel from "./Panel";
import FindingsExplorer, { type ExplorerFinding } from "./FindingsExplorer";
import PresenceSection from "./PresenceSection";
import type { PresenceRecommendation } from "@/lib/presence";
import SeverityChip from "./SeverityChip";
import ReferenceShell from "./ReferenceShell";
import LiveScanBoard from "./LiveScanBoard";
import {
  SEV_COLOR,
  SEV_ORDER,
  SEV_TEXT,
  attackLabel,
  countByAttack,
  countBySeverity,
} from "./chart-theme";

export interface ReportEvent {
  ts: string;
  agent: string;
  level: string;
  message: string;
}

/**
 * The report layout, shared by every scan — demo and real.
 *
 * While the scan runs, the page is the scanning console: phase stepper, the
 * AI-core band, findings materialising as the transcript confirms them, and
 * the live event log. When it completes, the console collapses to a band and
 * the full report — verdict, findings table, suspicious flags, presence —
 * takes over. One component, so the demo can never show something a real
 * scan won't.
 */
export default function ReportBody({
  sourceName,
  status,
  riskScore,
  summary,
  error,
  findings,
  events,
  live,
  startedAt,
  duration,
  engine,
  panelCount = 0,
  panel = [],
  presence,
  footer,
}: {
  sourceName: string;
  status: string;
  riskScore: number | null;
  summary: string | null;
  error: string | null;
  findings: ExplorerFinding[];
  events: ReportEvent[];
  live: boolean;
  startedAt?: string;
  duration?: string;
  engine?: string;
  panelCount?: number;
  panel?: string[];
  presence?: PresenceRecommendation[];
  footer?: React.ReactNode;
}) {
  const sevCounts = countBySeverity(findings);
  const attackCounts = countByAttack(findings);
  const vectors = Object.keys(attackCounts).length;
  const done = status === "done" || status === "failed";
  // The malware lens reports code that behaves like an attacker, not code that
  // lets one in — a different claim, so a different section. Rendering them in
  // the same table would read as "another bug to fix" rather than "stop and
  // verify what this file is".
  const suspicious = findings.filter((f) => f.source === "malware" || f.attackType === "suspicious-code");
  const clean = findings.filter((f) => !suspicious.includes(f));
  // Findings more than one model found independently. This is the number the
  // panel exists to produce, so it is stated where the verdict is read rather
  // than left to be inferred from badges further down the page.
  const corroborated = findings.filter((f) => (f.corroboration ?? 0) >= 2).length;

  // -----------------------------------------------------------------------
  // Running: the reference dashboard, fed by the live event stream. Same frame
  // as the finished overview, so the scan opens on the product it will end in.
  //
  // The shell carries its own chrome, which is why the app nav and breadcrumb
  // are NOT rendered here — the page cannot know when the scan finishes, so it
  // cannot decide to show them. The done branch below brings them back itself,
  // and the demo gets the same switch for free.
  // -----------------------------------------------------------------------
  if (!done) {
    return (
      <ReferenceShell title={sourceName}>
        <LiveScanBoard
          sourceName={sourceName}
          status={status}
          events={events}
          findings={findings}
          startedAt={startedAt}
          live={live}
        />
      </ReferenceShell>
    );
  }

  // -----------------------------------------------------------------------
  // Done (or failed): the full report, with the console collapsed to a band.
  // -----------------------------------------------------------------------
  return (
    <ReferenceShell title={sourceName}>
      {/* The report lands on the same reference dashboard the scan opened on.
          The old rail + scanning-theater page is gone; everything it carried
          is below — verdict, transcript, findings, suspicious flags and the
          presence (AEO/SEO) audit. */}
      <div className="space-y-4">
        {/* One line of scan metadata — what ran, for how long, and whether it
            finished. The log itself lives in the transcript below; repeating it
            here was the page saying everything twice. */}
        <LiveScanBoard
          sourceName={sourceName}
          status={status}
          events={events}
          findings={findings}
          startedAt={startedAt}
          live={live}
        />

        {/* Verdict — one sentence, then the score. No paragraph dump. */}
        <section className="panel" id="verdict" aria-live="polite">
          <header className="panel-head">
            <h2 className="panel-label">verdict</h2>
            {riskScore != null && <SeverityChip score={riskScore} />}
          </header>
          <div className="p-4">
            {status === "failed" ? (
              <p className="text-[13.5px] leading-relaxed text-crit">
                {error ?? "Something broke while scanning."}
              </p>
            ) : summary ? (
              <p className="max-w-3xl text-[15px] leading-relaxed text-fog">{summary}</p>
            ) : null}

            {findings.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-3">
                {SEV_ORDER.filter((s) => (sevCounts[s] ?? 0) > 0).map((s) => (
                  /* The word and its count take the severity's own colour, so
                     the tally is readable without matching a legend: red for
                     critical, salmon for high, amber for medium, green for low.
                     Same ramp as the table's marks and the filter chips. */
                  <span key={s} className={`flex items-baseline gap-1.5 ${SEV_TEXT[s] ?? "text-mist"}`}>
                    <span className="num text-[15px]">{sevCounts[s]}</span>
                    {/* The colour goes on the kicker itself, not just its
                        parent: .kicker declares its own colour, and a utility
                        class on the wrapper loses to it. */}
                    <span className="kicker" style={{ color: SEV_COLOR[s] }}>
                      {s}
                    </span>
                  </span>
                ))}
                <span className="ml-auto font-mono text-[11px] text-mist">
                  {vectors} attack {vectors === 1 ? "vector" : "vectors"} exercised
                </span>
              </div>
            )}

            {/* Who did the reviewing, and how much of it they agreed on. Stated
                as a fact about the method, because a confidence percentage the
                reader cannot interrogate is worth less than knowing three
                independent models reached the same conclusion. */}
            {panelCount > 0 && (
              <p
                className="mt-2 border-t border-line pt-2 font-mono text-[11px] text-mist"
              >
                {panelCount} reviewers contributed to this report
                {corroborated > 0 && (
                  <>
                    {" · "}
                    <span className="text-fog">{corroborated}</span>{" "}
                    {corroborated === 1 ? "finding" : "findings"} confirmed by more than one
                  </>
                )}
              </p>
            )}
          </div>
        </section>

        {/* Transcript — collapsed once the scan is finished, open while live. */}
        <details className="panel" id="transcript" open={!done}>
          <summary className="panel-head cursor-pointer list-none">
            <h2 className="panel-label">transcript</h2>
            <span className="flex items-center gap-3">
              <span className="panel-meta">{events.length} events</span>
              {live && (
                <span className="font-mono text-[10.5px] text-crit">
                  <span className="cursor-blink">●</span> LIVE
                </span>
              )}
              <Icon name="chevron-down" size={13} className="text-mist" />
            </span>
          </summary>
          <div className="max-h-80 overflow-y-auto p-3">
            {events.length === 0 ? (
              <p className="logline">
                <span className="ts">--:--</span>
                <span className="agent">SYSTEM</span>
                <span className="msg text-mist">waiting for scanner output…</span>
              </p>
            ) : (
              events.map((e, i) => (
                <p key={i} className={`logline level-${e.level}`}>
                  <span className="ts">{e.ts.slice(11, 19)}</span>
                  <span className="agent">{e.agent}</span>
                  <span className="msg">{e.message}</span>
                </p>
              ))
            )}
            {live && (
              <p className="logline">
                <span className="ts" />
                <span className="agent" />
                <span className="msg cursor-blink text-amber">▌</span>
              </p>
            )}
          </div>
        </details>

        {/* Findings table — the payload */}
        {clean.length > 0 ? (
          <details open className="ref-card min-w-0 px-5 py-4">
            <summary className="flex cursor-pointer list-none items-center justify-between text-[17px] font-semibold tracking-[-0.01em] text-[#fcfcfc]">
              Findings
              <span className="text-[13px] font-normal text-[#a1a1a1]">
                {clean.length} shown
              </span>
            </summary>
            <div className="mt-4 max-h-[var(--findings-h)] overflow-y-auto">
              <FindingsExplorer
                findings={clean}
                panelSize={panelCount}
                projectName={sourceName}
                hideHead
              />
            </div>
          </details>
        ) : (
          !done && (
            <Panel label="findings">
              <p className="flex items-center gap-2 py-2 font-mono text-[11.5px] text-mist">
                <span className="cursor-blink h-1.5 w-1.5 rounded-full bg-crit" />
                attacking — findings appear as they&apos;re confirmed
              </p>
            </Panel>
          )
        )}
        {status === "done" && clean.length === 0 && suspicious.length === 0 && (
          <Panel label="findings">
              <div className="flex items-start gap-3 py-2">
                <Icon name="shield-check" size={20} className="text-ok" />
                <div>
                  <p className="font-display text-[14px] font-semibold">Nothing exploitable surfaced in this pass</p>
                  <p className="mt-2 max-w-2xl text-[12.5px] leading-relaxed text-mist">
                    A clean scan is a floor, not a certificate: every scanner has blind spots, and
                    code that has never been security-reviewed almost always has something worth
                    fixing. Re-scan after any change to authentication, database queries, or file
                    handling — and re-scan periodically, because the attack pack grows over time.
                  </p>
                </div>
              </div>
          </Panel>
        )}

        {/* Suspicious or potentially malicious code — its own section, and an
            honest framing: these are flags from reading the files, not verdicts.
            Nothing here was executed, and the copy says so. */}
        {done && suspicious.length > 0 && (
          <section
            className="panel"
            id="suspicious"
            style={{ borderColor: "color-mix(in srgb, var(--color-crit) 38%, transparent)" }}
          >
            <header className="panel-head">
              <h2 className="panel-label">suspicious code — flagged, never executed</h2>
              <span className="panel-meta" style={{ color: "var(--color-crit)" }}>
                {suspicious.length} flag{suspicious.length === 1 ? "" : "s"}
              </span>
            </header>
            <div className="space-y-3 p-4">
              <p className="font-mono text-[11.5px] leading-relaxed text-mist">
                These files match behavior associated with malware — persistence, credential
                theft, destructive payloads, or deliberate obfuscation. This is a static review:
                nothing was run, and a flag can be a false alarm (your own backup cron, a vendored
                minified bundle). Verify by reading the file — not by running it.
              </p>
              <FindingsExplorer
                findings={suspicious}
                lockSeverity={null}
                panelSize={0}
                projectName={sourceName}
              />
            </div>
          </section>
        )}

        {/* Presence — SEO / AEO / brand. The "complete package" half of the
            report, in the same chrome and fix-prompt flow as the findings. */}
        {done && presence && presence.length > 0 && (
          <PresenceSection recommendations={presence} projectName={sourceName} />
        )}

        {/* Which vectors were exercised — honest coverage in both directions:
            with findings it names what was hit, on a clean scan it names what
            was tried and came back empty. */}
        {done && (
          <p className="px-1 font-mono text-[10.5px] leading-relaxed text-mist">
            {clean.length > 0
              ? `Vectors run: ${Object.keys(attackCounts).map(attackLabel).join(" · ")}`
              : "Every vector in the pack was run and came back clean — see the note above on what a clean scan does not mean."}
          </p>
        )}

        {footer}
      </div>
    </ReferenceShell>
  );
}
