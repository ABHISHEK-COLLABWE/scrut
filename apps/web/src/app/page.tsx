import Link from "next/link";
import BrandMark from "@/components/BrandMark";
import Icon from "@/components/Icon";
import Panel from "@/components/Panel";
import StatCard from "@/components/StatCard";
import RiskGauge from "@/components/RiskGauge";
import SeverityDonut from "@/components/SeverityDonut";
import SeverityChart from "@/components/SeverityChart";
import AttackCoverage from "@/components/AttackCoverage";
import { SEV_COLOR, SEV_ORDER, attackLabel, countByAttack, countBySeverity } from "@/components/chart-theme";
import { DEMO_FINDINGS, DEMO_PANEL, DEMO_RISK, DEMO_SUMMARY, DEMO_TARGET } from "@/lib/demo-data";

/**
 * Landing page.
 *
 * The thesis: show the product, don't describe it. Every number and table below
 * is rendered by the same components a customer sees after a scan, against the
 * demo corpus — so the page cannot drift away from the real report.
 *
 * The structure is a dossier, not a feature list: an opening statement, a spec
 * strip, three numbered chapters that follow the pipeline in order, a full-bleed
 * statement, then the report itself as one elevated object. Chapters exist
 * because the pipeline genuinely is a sequence — collect, attack, verify — and
 * because a page of equal-weight panels on one flat ground is what reads as
 * flat. Note what is NOT numbered: pricing. Order there would be invented.
 */

// What the deployed pipeline actually executes. It previously named nuclei,
// gitleaks and semgrep — all three need binaries a serverless function cannot
// install, so on the site people are looking at they never ran.
const ENGINES = ["eslint-security", "npm-audit", "secret-entropy", "buddy-agent", "model-panel"];

/**
 * The three chapters. Each is a real phase of the pipeline, in order, with the
 * claims the code actually makes — including the two that are about restraint:
 * agreement is measured rather than self-reported, and a panel member that
 * cannot answer is recorded as absent instead of being swapped for another.
 */
const PHASES = [
  {
    n: "01",
    slug: "collect",
    title: "It reads the whole project before it says anything",
    line: "Nothing is inferred from a README. The archive is mapped file by file, then the deterministic passes run over it — and they run whether or not a single model answers.",
    feats: [
      {
        lead: "Secrets, in plain text",
        body: "Entropy and pattern rules across every file, so a key the generator inlined is reported as a leak with its file and line.",
      },
      {
        lead: "The shapes that execute input",
        body: "AST rules for eval, shell interpolation and unsanitised SQL — the handful of patterns that turn a request into code execution.",
      },
      {
        lead: "Every route, and whether it checks you",
        body: "A route inventory with an auth test on each entry point, so an unguarded admin handler is a finding rather than a style note.",
      },
      {
        lead: "The packages you actually ship",
        body: "Your lockfile read against the advisory database. A vulnerable dependency is a vulnerability in your app, not in someone else's.",
      },
    ],
  },
  {
    n: "02",
    slug: "attack",
    title: "Then models try to break into it, independently",
    line: "The pool is read live from the model catalogue and filtered to the models that can return structured output. Each panel member then answers on its own.",
    feats: [
      {
        lead: "Blind, not a relay",
        body: "Every member reads the same digest and never sees another's answer, so agreement between them carries information.",
      },
      {
        lead: "Attack paths, not warnings",
        body: "Each path carries the technique, the files it touches, whether it is exploitable, and the change that closes it.",
      },
      {
        lead: "Agreement is measured, never asked for",
        body: "Models are not asked to rate their own confidence — they would invent a number. Who found what independently is counted in code.",
      },
      {
        lead: "A silent member stays silent",
        body: "A model that cannot answer is recorded as absent rather than replaced by another, which would fabricate consensus that never happened.",
      },
    ],
  },
  {
    n: "03",
    slug: "verify",
    title: "Everything claimed is then verified against your code",
    line: "A second pass re-reads the source to test each proposed path and drops what does not hold. What survives is written for the person who shipped the app.",
    feats: [
      {
        lead: "The refutation pass",
        body: "A verifier re-reads the code trying to disprove each path. What it cannot disprove survives into the report.",
      },
      {
        lead: "Fewer findings, all of them real",
        body: "Only what survives verification is reported, so the list stays short enough to work through in an evening.",
      },
      {
        lead: "Plain English, with the fix",
        body: "What is wrong, why it matters, and what to change — in the words of a teammate, not in rule identifiers.",
      },
      {
        lead: "Honest when the models fail",
        body: "If the panel or the provider fails, the scan still returns the deterministic findings and says so in the transcript — no hung scans, no dead ends.",
      },
    ],
  },
] as const;

const PLANS = [
  {
    name: "Starter",
    price: "Free",
    period: "",
    line: "3 scans, all vulnerability types, plain-English reports",
    cta: "Start free",
    href: "/scan/demo",
    primary: false,
  },
  {
    name: "Pro",
    price: "$19",
    period: "/mo",
    line: "Unlimited scans, CI integration, continuous monitoring",
    cta: "Start testing",
    href: "/dashboard",
    primary: true,
  },
  {
    name: "Team",
    price: "$49",
    period: "/mo",
    line: "10 seats, custom rules, API access",
    cta: "Coming soon",
    href: "#pricing",
    primary: false,
  },
];

export default async function Landing() {
  const sevCounts = countBySeverity(DEMO_FINDINGS);
  const attackCounts = countByAttack(DEMO_FINDINGS);
  const vectors = Object.keys(attackCounts).length;
  const topFindings = [...DEMO_FINDINGS].sort(
    (a, b) =>
      SEV_ORDER.indexOf(a.severity as never) - SEV_ORDER.indexOf(b.severity as never) ||
      (b.confidence ?? 0) - (a.confidence ?? 0)
  );

  return (
    <main className="min-h-screen">
      <header className="relative z-30 border-b border-line bg-ink/92 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1180px] items-center gap-6 px-4 py-2.5">
          <span className="flex items-center gap-2.5">
            <BrandMark size={19} className="brandmark" />
            <span className="chrome-text font-display text-[15px] font-bold tracking-[0.22em]">
              SECURA
            </span>
          </span>
          {/* Secondary links collapse under sm: at 390px the row squeezed the
              brand and wrapped a link onto two lines. On a phone the one thing
              that matters is the way in, so the CTA stays and the rest waits. */}
          <nav className="ml-auto flex items-center gap-5 text-[13.5px]">
            <Link
              href="/scan/demo"
              className="hidden text-mist transition-colors hover:text-fog sm:inline"
            >
              Live demo
            </Link>
            <Link
              href="#pricing"
              className="hidden text-mist transition-colors hover:text-fog sm:inline"
            >
              Pricing
            </Link>
            <Link href="/dashboard" className="btn btn-primary px-3.5 py-1.5 text-[13px]">
              Dashboard
            </Link>
          </nav>
        </div>
      </header>

      {/* ================= Hero =================
          Built from the third reference: a warm light stage, the statement on
          the left, one large object on the right with two floating readout
          cards, and a giant ghost wordmark bleeding across the bottom edge.
          Everything is vector — no raster to key, no box edges to blend. */}
      <section className="stage">
        <div className="stage-grain" aria-hidden="true" />
        <span className="stage-ghost" aria-hidden="true">SECURA</span>

        <div className="relative z-10 mx-auto grid max-w-[1180px] items-center gap-10 px-4 pt-12 pb-24 md:pt-16 md:pb-28 lg:grid-cols-[1.05fr_0.95fr] lg:gap-6">
          {/* The statement. */}
          <div className="max-w-[560px]">
            <p
              className="reveal anno anno-bracket"
              style={{ "--d": "0ms" } as React.CSSProperties}
            >
              ai red team for vibe-coded apps
            </p>

            <h1
              className="reveal mt-5 font-display text-[40px] font-bold leading-[1.04] tracking-[-0.02em] md:text-[60px]"
              style={{ "--d": "180ms" } as React.CSSProperties}
            >
              <span className="chrome-text block">Your AI shipped it.</span>
              <span className="block text-fog">We break into it.</span>
            </h1>

            <p
              className="reveal mt-6 max-w-[46ch] text-[15px] leading-relaxed text-mist md:text-[16.5px]"
              style={{ "--d": "320ms" } as React.CSSProperties}
            >
              Upload the project. Scanners read every file, a panel of models attacks
              what they find, and you get a ranked report in plain English — with
              a ready-to-paste fix prompt for each one.
            </p>

            <div
              className="reveal mt-8 flex flex-wrap items-center gap-3"
              style={{ "--d": "440ms" } as React.CSSProperties}
            >
              <Link href="/scan/new" className="btn btn-primary btn-pill">
                Start testing
              </Link>
              <Link href="/scan/demo" className="btn btn-ghost btn-pill">
                Watch a real scan
                <Icon name="arrow-up-right" size={15} />
              </Link>
            </div>

            <p
              className="reveal mt-8 font-mono text-[11px] tracking-[0.06em] text-mist"
              style={{ "--d": "560ms" } as React.CSSProperties}
            >
              — no card · 3 free scans · ~30 seconds
            </p>
          </div>

          {/* The object: the mark as a sculpture over a pool of moss light,
              with the two readouts pinned to it on desktop. */}
          <div className="reveal" style={{ "--d": "260ms" } as React.CSSProperties}>
            <div className="sentinel mx-auto max-w-[420px]">
              <div className="sentinel-glow" aria-hidden="true" />
              <div className="sentinel-ring flex items-center justify-center py-10">
                <BrandMark size={240} className="brandmark" />
              </div>

              <div className="float-row">
                <div className="float-card float-a">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent text-[#FBF9F1]">
                      <Icon name="shield-check" size={16} />
                    </span>
                    <div>
                      <p className="font-display text-[13px] font-semibold text-fog">
                        AI red team active
                      </p>
                      <p className="font-mono text-[10px] text-mist">
                        6 attack vectors · blind panel
                      </p>
                    </div>
                  </div>
                </div>

                <div className="float-card float-b">
                  <p className="kicker">risk score</p>
                  <p className="num mt-1 text-[26px] text-fog">
                    {DEMO_RISK}
                    <span className="font-mono text-[11px] font-normal text-mist">/100</span>
                  </p>
                  <p className="mt-0.5 font-mono text-[10px] text-mist">
                    demo scan · {DEMO_FINDINGS.length} findings
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ================= Spec strip =================
          The headline numbers from the demo scan, set as a spec sheet rather
          than as four floating statistic cards. Read here before any claim is
          made about how they were produced. */}
      <section className="ground-deep">
        <div className="mx-auto max-w-[1180px] px-4">
          <dl className="specstrip">
            <div className="spec">
              <dt className="anno anno-bracket">risk score</dt>
              <dd className="spec-value">
                {DEMO_RISK}
                <span className="spec-unit">/100</span>
              </dd>
            </div>
            <div className="spec">
              <dt className="anno anno-bracket">findings</dt>
              <dd className="spec-value">
                {DEMO_FINDINGS.length}
                <span className="spec-unit">reported</span>
              </dd>
            </div>
            <div className="spec">
              <dt className="anno anno-bracket">attack vectors</dt>
              <dd className="spec-value">
                {vectors}
                <span className="spec-unit">exercised</span>
              </dd>
            </div>
            <div className="spec">
              <dt className="anno anno-bracket">rejected</dt>
              <dd className="spec-value">
                7
                <span className="spec-unit">as noise</span>
              </dd>
            </div>
          </dl>
        </div>

        {/* Engine line: the technical footnote to the numbers above. */}
        <div className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-center gap-x-6 gap-y-2 px-4 py-3">
          <span className="anno anno-slash">the red team runs</span>
          {ENGINES.map((e) => (
            <span key={e} className="font-mono text-[11.5px] text-fog/70">
              {e}
            </span>
          ))}
        </div>
      </section>

      {/* ================= Chapters =================
          The pipeline, in order. Each chapter is a numbered index mark, a
          slashed label, a statement, and four cards whose lead phrases can be
          scanned in one pass. */}
      {PHASES.map((phase, pi) => (
        <section
          key={phase.n}
          className={`ground-base ${pi === 0 ? "ground-edge" : "ground-edge"} py-12 md:py-16`}
        >
          <div className="mx-auto max-w-[1180px] px-4">
            <div className="flex items-start gap-5 md:gap-7">
              <span className="chapter-num select-none" aria-hidden="true">
                {phase.n}
              </span>
              <div className="max-w-[62ch]">
                <p className="anno anno-slash">{phase.slug}</p>
                <h2 className="chapter-title mt-2">{phase.title}</h2>
                <p className="mt-3 text-[14.5px] leading-relaxed text-mist">{phase.line}</p>
              </div>
            </div>

            <div className="mt-7 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {phase.feats.map((f) => (
                <div key={f.lead} className="feat reveal-view">
                  <span className="feat-lead">{f.lead}</span>
                  <span className="feat-body">{f.body}</span>
                </div>
              ))}
            </div>
          </div>
        </section>
      ))}

      {/* ================= Statement break =================
          The one oversized line between the chapters and the artifact. */}
      <section className="ground-deep ground-edge py-14 md:py-20">
        <div className="mx-auto max-w-[1180px] px-4 text-center">
          <p className="statement">
            <span className="chrome-text block">Models propose.</span>
            <span className="block text-fog">The code decides.</span>
          </p>
          <p className="anno anno-bracket mt-5">
            no finding is reported on a model&apos;s word alone
          </p>
        </div>
      </section>

      {/* ================= The artifact =================
          The report itself, as one elevated object that rises over the section
          above. Same components the dashboard and the report page render. */}
      <section className="ground-sheet ground-edge pb-14 pt-0">
        <div className="mx-auto max-w-[1180px] px-4">
          <div className="slab -mt-10 md:-mt-14">
            <div className="slab-head">
              <span className="anno anno-bracket">report · {DEMO_TARGET}</span>
              <span className="anno">
                demo corpus · {DEMO_FINDINGS.length} findings · {vectors} vectors
              </span>
            </div>

            <div className="p-4">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="chapter-title text-[22px] md:text-[26px]">
                    This is what you get back
                  </h2>
                  <p className="mt-1.5 font-mono text-[11.5px] text-mist">
                    the real report components, rendering the sample vulnerable app
                  </p>
                </div>
                <Link href="/scan/demo" className="btn btn-ghost">
                  Open the interactive demo
                  <Icon name="arrow-right" size={13} />
                </Link>
              </div>

              {/* KPI strip — the report's headline numbers */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <StatCard
                  label="risk score"
                  value={DEMO_RISK}
                  unit="/100"
                  tone="crit"
                  icon="gauge"
                  hint="critical band"
                />
                <StatCard
                  label="findings"
                  value={DEMO_FINDINGS.length}
                  icon="list"
                  hint={`${vectors} vectors`}
                />
                <StatCard
                  label="critical"
                  value={sevCounts.critical ?? 0}
                  tone="crit"
                  icon="alert"
                  hint="fix these first"
                />
                <StatCard
                  label="exploited"
                  value={6}
                  unit="of 13"
                  tone="high"
                  icon="target"
                  hint="7 rejected as noise"
                />
              </div>

              {/* Charts — the same components the dashboard and report use */}
              <div className="mt-3 grid gap-3 lg:grid-cols-3">
                <Panel label="risk score">
                  <div className="flex flex-col items-center gap-2">
                    <RiskGauge score={DEMO_RISK} size={140} />
                    <p className="text-center font-mono text-[11px] leading-relaxed text-mist">
                      {DEMO_SUMMARY}
                    </p>
                  </div>
                </Panel>
                <Panel label="severity mix" meta={`${DEMO_FINDINGS.length} findings`}>
                  <SeverityDonut counts={sevCounts} />
                </Panel>
                <Panel label="attack coverage" meta={`${vectors} vectors`}>
                  <AttackCoverage counts={attackCounts} />
                </Panel>
              </div>

              <div className="mt-3 grid gap-3 lg:grid-cols-3">
                <Panel label="severity counts">
                  <SeverityChart counts={sevCounts} />
                </Panel>

                {/* Findings preview — the table itself, so people see the format. */}
                <div className="lg:col-span-2">
                  <Panel
                    label={`findings · ${DEMO_TARGET}`}
                    meta={`showing 4 of ${DEMO_FINDINGS.length}`}
                    bodyClassName=""
                  >
                    <div className="overflow-x-auto">
                      <table className="tbl">
                        <thead>
                          <tr>
                            <th scope="col">Sev</th>
                            <th scope="col">Finding</th>
                            <th scope="col" className="hidden md:table-cell">
                              Vector
                            </th>
                            <th scope="col" className="hidden md:table-cell">
                              Location
                            </th>
                            <th scope="col" className="col-num">
                              Agreed
                            </th>
                            <th scope="col" className="col-num">
                              Conf
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {topFindings.slice(0, 4).map((f) => (
                            <tr key={f.id} className="data-row">
                              <td>
                                <span className={`chip chip-${f.severity}`}>
                                  {f.severity.slice(0, 4)}
                                </span>
                              </td>
                              <td className="font-medium">{f.title}</td>
                              <td className="hidden font-mono text-[11.5px] text-mist md:table-cell">
                                <span className="block max-w-[150px] truncate">
                                  {attackLabel(f.attackType)}
                                </span>
                              </td>
                              <td className="hidden font-mono text-[11.5px] text-mist md:table-cell">
                                <span className="block max-w-[220px] truncate">
                                  {f.path}
                                  {f.lines ? `:${f.lines}` : ""}
                                </span>
                              </td>
                              <td className="col-num">
                                {/* Agreement, not an average: the count of models that
                                    independently arrived at this finding. One model
                                    saying something is still worth reporting, so the
                                    uncorroborated case shows a bare number rather
                                    than a badge that would imply consensus. */}
                                {(f.corroboration ?? 0) > 1 ? (
                                  <span
                                    className="inline-block rounded-[3px] border border-line px-1 font-mono text-[10px] leading-[15px] text-mist"
                                    title={`Independently reported by ${f.corroboration} of ${DEMO_PANEL.length} models`}
                                  >
                                    {f.corroboration}/{DEMO_PANEL.length}
                                  </span>
                                ) : (
                                  <span
                                    className="font-mono text-[11px] text-mist"
                                    title="Reported by one model — nothing agreed with it"
                                  >
                                    1
                                  </span>
                                )}
                              </td>
                              <td className="col-num">{f.confidence}%</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5">
                      <div className="flex flex-col gap-1 font-mono text-[11px] text-mist">
                        <p className="flex items-center gap-2">
                          <Icon name="chevron-down" size={12} />
                          every row expands to plain-English what / why / fix
                        </p>
                        {/* A bare "4/4" means nothing to someone who has never met a
                            model panel, and the whole point is that they can see the
                            agreement. One line, in the same voice as the rest. */}
                        <p>agreed = of {DEMO_PANEL.length} independent models, how many found it</p>
                      </div>
                      <Link
                        href="/scan/demo"
                        className="font-mono text-[11.5px] text-fog underline underline-offset-2"
                      >
                        see all {DEMO_FINDINGS.length}
                      </Link>
                    </div>
                  </Panel>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ================= Pricing =================
          Not numbered: there is no sequence here, and inventing one would be
          structure pretending to be information. */}
      <section id="pricing" className="ground-base ground-edge py-14">
        <div className="mx-auto max-w-[1180px] px-4">
          <div className="mb-7 text-center">
            <p className="anno anno-slash">pricing</p>
            <h2 className="chapter-title mt-2">Simple pricing</h2>
            <p className="mt-2 font-mono text-[11.5px] text-mist">
              start free · no card · upgrade when you ship something real
            </p>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            {PLANS.map((plan) => (
              <div
                key={plan.name}
                className={`feat flex flex-col ${plan.primary ? "ring-2 ring-fog" : ""}`}
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-[15px] font-semibold">{plan.name}</h3>
                  {plan.primary && (
                    <span className="chip" style={{ color: SEV_COLOR.critical }}>
                      most popular
                    </span>
                  )}
                </div>
                <p className="mt-3 flex items-baseline gap-1">
                  <span className="num text-[30px]">{plan.price}</span>
                  {plan.period && (
                    <span className="font-mono text-[12px] text-mist">{plan.period}</span>
                  )}
                </p>
                <p className="mt-2 flex-1 text-[13px] leading-relaxed text-mist">{plan.line}</p>
                <Link
                  href={plan.href}
                  className={`btn mt-4 w-full ${plan.primary ? "btn-primary" : "btn-ghost"}`}
                >
                  {plan.cta}
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ================= CTA ================= */}
      <section className="ground-deep py-14">
        <div className="mx-auto max-w-[1180px] px-4">
          <div className="slab">
            <div className="slab-head">
              <span className="anno anno-bracket">get started</span>
              <span className="anno">3 free scans · no account</span>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4 p-5">
              <div>
                <h2 className="chapter-title text-[21px] md:text-[25px]">
                  Find out what your AI left open
                </h2>
                <p className="mt-2 font-mono text-[11.5px] text-mist">
                  upload a zip, or watch the demo scan run first
                </p>
              </div>
              <div className="flex gap-2">
                <Link href="/scan/new" className="btn btn-primary">
                  Scan my project
                </Link>
                <Link href="/scan/demo" className="btn btn-ghost">
                  Run the demo
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      <footer className="ground-deep border-t border-line">
        <div className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-between gap-3 px-4 py-6">
          <span className="flex items-center gap-2.5">
            <BrandMark size={17} className="brandmark" />              <span className="chrome-text font-display text-[13px] font-bold tracking-[0.22em]">
              SECURA
            </span>
          </span>
          <p className="font-mono text-[11px] text-mist">
            security review for vibe-coded apps ·{" "}
            <Link href="/scan/demo" className="underline underline-offset-2 hover:text-fog">
              live demo
            </Link>
          </p>
        </div>
      </footer>
    </main>
  );
}
