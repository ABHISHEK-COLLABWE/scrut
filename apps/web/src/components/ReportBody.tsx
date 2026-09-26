import type { ReactNode } from "react";
import Icon from "./Icon";
import Panel from "./Panel";
import ReportRail from "./ReportRail";
import SeverityDonut from "./SeverityDonut";
import SeverityChart from "./SeverityChart";
import AttackCoverage from "./AttackCoverage";
import FindingsExplorer, { type ExplorerFinding } from "./FindingsExplorer";
import SeverityChip from "./SeverityChip";
import { attackLabel, countByAttack, countBySeverity } from "./chart-theme";

export interface ReportEvent {
  ts: string;
  agent: string;
  level: string;
  message: string;
}

/**
 * The report layout, shared by the live scan and the demo so the two can never
 * drift apart. Layout is a rail plus a single working column: summary numbers
 * on the left, evidence and the fix list on the right, transcript collapsed
 * until asked for.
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
  panel = [],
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
  /** The models that actually contributed, in the order they answered. */
  panel?: string[];
  footer?: ReactNode;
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

  return (
    <div className="grid gap-4 lg:grid-cols-[248px_minmax(0,1fr)]">
      <ReportRail
        sourceName={sourceName}
        status={status}
        riskScore={riskScore}
        counts={sevCounts}
        total={findings.length}
        vectors={vectors}
        live={live}
        startedAt={startedAt}
        duration={duration}
        engine={engine}
        index={[
          { href: "#verdict", label: "verdict" },
          { href: "#charts", label: "breakdown" },
          { href: "#transcript", label: "transcript", count: events.length },
          { href: "#findings", label: "findings", count: clean.length },
          ...(suspicious.length > 0
            ? [{ href: "#suspicious", label: "suspicious", count: suspicious.length }]
            : []),
        ]}
      />

      <div className="min-w-0 space-y-4">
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
            ) : (
              <p className="flex items-center gap-2 font-mono text-[12px] text-mist">
                <span className="cursor-blink h-1.5 w-1.5 rounded-full bg-crit" />
                scanning — findings appear as they&apos;re confirmed
              </p>
            )}

            {findings.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-3">
                {["critical", "high", "medium", "low", "info"]
                  .filter((s) => (sevCounts[s] ?? 0) > 0)
                  .map((s) => (
                    <span key={s} className="flex items-baseline gap-1.5">
                      <span className="num text-[15px]">
                        {sevCounts[s]}
                      </span>
                      <span className="kicker">{s}</span>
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
            {panel.length > 0 && (
              <p
                className="mt-2 border-t border-line pt-2 font-mono text-[11px] text-mist"
                title={panel.join(", ")}
              >
                {panel.length} independent {panel.length === 1 ? "model" : "models"} reviewed this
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

        {/* Breakdown charts */}
        <div className="grid gap-4 md:grid-cols-3" id="charts">
          <Panel label="severity mix">
            <SeverityDonut counts={sevCounts} />
          </Panel>
          <Panel label="severity counts">
            <SeverityChart counts={sevCounts} />
          </Panel>
          <Panel label="attack coverage">
            <AttackCoverage counts={attackCounts} />
          </Panel>
        </div>

        {/* Transcript — collapsed once the scan is finished, open while live. */}
        <details className="panel" id="transcript" open={live || !done}>
          <summary className="panel-head cursor-pointer list-none">
            <h2 className="panel-label">op transcript</h2>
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
          <FindingsExplorer
            findings={clean}
            panelSize={panel.length}
            projectName={sourceName}
          />
        ) : (
          done && suspicious.length === 0 && (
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
          )
        )}

        {/* Suspicious or potentially malicious code — its own section, and an
            honest framing: these are flags from reading the files, not verdicts.
            Nothing here was executed, and the copy says so. */}
        {done && suspicious.length > 0 && (
          <section className="panel" id="suspicious" style={{ borderColor: "rgba(255,92,92,0.35)" }}>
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
    </div>
  );
}
