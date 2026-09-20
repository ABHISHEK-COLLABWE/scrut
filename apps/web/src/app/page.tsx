import Link from "next/link";
import BrandMark from "@/components/BrandMark";
import Icon, { ATTACK_ICON } from "@/components/Icon";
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
 * The thesis: show the product, don't describe it. Instead of paragraphs
 * explaining what we check, this page renders the real report components
 * against the demo corpus — the same donuts, bars, and findings table a
 * customer sees after a scan. Copy is cut to labels.
 */

// What the deployed pipeline actually executes. It previously named nuclei,
// gitleaks and semgrep — all three need binaries a serverless function cannot
// install, so on the site people are looking at they never ran. eslint-security
// is the SAST that does, and the panel of models was the one engine missing.
const ENGINES = ["eslint-security", "npm-audit", "secret-entropy", "buddy-agent", "model-panel"];

const STEPS = [
  {
    n: "01",
    icon: "download" as const,
    h: "Drop the zip",
    p: "Your project as an archive. node_modules not needed.",
  },
  {
    n: "02",
    icon: "target" as const,
    h: "We attack it",
    p: "Static scanners, then a live sandbox we probe like an intruder.",
  },
  {
    n: "03",
    icon: "list" as const,
    h: "Read the report",
    p: "Ranked findings, plain English, with the fix for each one.",
  },
];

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
      <header className="relative z-20 border-b border-line">
        <div className="mx-auto flex max-w-[1180px] items-center gap-6 px-4 py-2.5">
          <span className="flex items-center gap-2.5">
            <BrandMark size={19} className="brandmark" />
            <span className="chrome-text font-display text-[15px] font-bold tracking-[0.22em]">
              LOOPGUARD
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
            <Link
              href="/dashboard"
              className="btn btn-primary px-3.5 py-1.5 text-[13px]"
            >
              Dashboard
            </Link>
          </nav>
        </div>
      </header>

      {/* ================= Hero — the lit stage =================
          One light, one object, one statement. The mark is the supplied brand
          art, feathered into the stage so its own rectangle never reads as a
          box; the headline's first line wears the same chrome ramp as the
          glyph. Everything enters on a single staggered reveal, in reading
          order, so the page assembles itself once and then holds still. */}
      <section className="stage">
        <div className="mark-wall" aria-hidden="true" />
        <div className="stage-glow" aria-hidden="true" />
        <div className="stage-grid" aria-hidden="true" />

        <div className="relative z-10 mx-auto max-w-[1180px] px-4 pt-14 pb-16 text-center md:pt-20 md:pb-24">
          <span
            className="reveal flex items-center justify-center gap-3"
            style={{ "--d": "0ms" } as React.CSSProperties}
          >
            <BrandMark size={34} className="brandmark" />
            <span className="chrome-text font-display text-[17px] font-semibold tracking-[0.36em] uppercase md:text-[20px]">
              LoopGuard
            </span>
          </span>

          <h1
            className="reveal mx-auto mt-7 max-w-[20ch] font-display text-[38px] font-bold leading-[1.03] tracking-[-0.02em] text-fog md:mt-9 md:text-[62px]"
            style={{ "--d": "340ms" } as React.CSSProperties}
          >
            <span className="chrome-text block">Your AI shipped it.</span>
            <span className="block">We break into it.</span>
          </h1>

          <p
            className="reveal mx-auto mt-6 max-w-[48ch] text-[15px] leading-relaxed text-mist md:text-[16.5px]"
            style={{ "--d": "460ms" } as React.CSSProperties}
          >
            Upload the project. Scanners read every file, a red-team panel attacks what they
            find, and you get a ranked report in plain English — with the fix for each one.
          </p>

          <div
            className="reveal mt-8 flex flex-wrap items-center justify-center gap-3"
            style={{ "--d": "580ms" } as React.CSSProperties}
          >
            <Link href="/scan/new" className="btn btn-primary btn-pill">
              Scan my project
            </Link>
            <Link href="/scan/demo" className="btn btn-ghost btn-pill">
              Watch a real scan
              <Icon name="arrow-up-right" size={15} />
            </Link>
          </div>

          <p
            className="reveal mt-4 font-mono text-[11px] tracking-[0.06em] text-mist"
            style={{ "--d": "700ms" } as React.CSSProperties}
          >
            no card · 3 free scans · ~30 seconds
          </p>
        </div>

        <div className="stage-vignette" aria-hidden="true" />
        <div className="stage-grain" aria-hidden="true" />
      </section>

      {/* Engine strip — proof, compressed to one line. */}
      <section className="relative z-10 border-y border-line">
        <div className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-center gap-x-7 gap-y-2 px-4 py-3">
          <span className="kicker">the red team runs</span>
          {ENGINES.map((e) => (
            <span key={e} className="font-mono text-[11.5px] text-fog/70">
              {e}
            </span>
          ))}
        </div>
      </section>

      {/* ================= The product, not a description of it ================= */}
      <section className="relative z-10 mx-auto max-w-[1180px] px-4 py-10">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="font-display text-[22px] font-semibold">
              This is what you get back
            </h2>
            <p className="mt-1 font-mono text-[11.5px] text-mist">
              a real report from our sample vulnerable app · {vectors} attack vectors exercised
            </p>
          </div>
          <Link href="/scan/demo" className="btn btn-ghost">
            Open the interactive demo
            <Icon name="arrow-right" size={13} />
          </Link>
        </div>

        {/* KPI strip — the report's headline numbers */}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <StatCard label="risk score" value={DEMO_RISK} unit="/100" tone="crit" icon="gauge" hint="critical band" />
          <StatCard label="findings" value={DEMO_FINDINGS.length} icon="list" hint={`${vectors} vectors`} />
          <StatCard label="critical" value={sevCounts.critical ?? 0} tone="crit" icon="alert" hint="fix these first" />
          <StatCard label="exploited" value={6} unit="of 13" tone="high" icon="target" hint="7 rejected as noise" />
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
                          <span className={`chip chip-${f.severity}`}>{f.severity.slice(0, 4)}</span>
                        </td>
                        <td className="font-medium">{f.title}</td>
                        <td className="hidden font-mono text-[11.5px] text-mist md:table-cell">
                          <span className="block max-w-[150px] truncate">{attackLabel(f.attackType)}</span>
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
                  <p>
                    agreed = of {DEMO_PANEL.length} independent models, how many found it
                  </p>
                </div>
                <Link href="/scan/demo" className="font-mono text-[11.5px] text-fog underline underline-offset-2">
                  see all {DEMO_FINDINGS.length}
                </Link>
              </div>
            </Panel>
          </div>
        </div>
      </section>

      {/* ================= How it works — a real sequence, so numbering earns its place ================= */}
      <section className="relative z-10 mx-auto max-w-[1180px] px-4 py-6">
        <div className="grid gap-3 md:grid-cols-3">
          {STEPS.map((s) => (
            <Panel key={s.n} label={`step ${s.n}`}>
              <div className="flex items-start gap-3">
                <Icon name={s.icon} size={20} className="mt-0.5 shrink-0 text-fog" />
                <div>
                  <h3 className="font-display text-[15px] font-semibold">{s.h}</h3>
                  <p className="mt-1 text-[13.5px] leading-relaxed text-mist">{s.p}</p>
                </div>
              </div>
            </Panel>
          ))}
        </div>
      </section>

      {/* ================= Pricing ================= */}
      <section id="pricing" className="relative z-10 mx-auto max-w-[1180px] px-4 py-12">
        <div className="mb-6 text-center">
          <h2 className="font-display text-[26px] font-semibold">Simple pricing</h2>
          <p className="mt-1.5 font-mono text-[11.5px] text-mist">
            start free · no card · upgrade when you ship something real
          </p>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {PLANS.map((plan) => (
            <div
              key={plan.name}
              className={`panel flex flex-col p-5 ${plan.primary ? "ring-2 ring-fog" : ""}`}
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
                {plan.period && <span className="font-mono text-[12px] text-mist">{plan.period}</span>}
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
      </section>

      {/* ================= CTA ================= */}
      <section className="relative z-10 mx-auto max-w-[1180px] px-4 pb-14">
        <Panel label="get started">
          <div className="flex flex-wrap items-center justify-between gap-4 py-2">
            <div>
              <h2 className="font-display text-[19px] font-semibold">
                Find out what your AI left open
              </h2>
              <p className="mt-1 font-mono text-[11.5px] text-mist">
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
        </Panel>
      </section>

      <footer className="relative z-10 border-t border-line">
        <div className="mx-auto flex max-w-[1180px] flex-wrap items-center justify-between gap-3 px-4 py-6">
          <span className="flex items-center gap-2.5">
            <BrandMark size={17} className="brandmark" />
            <span className="chrome-text font-display text-[13px] font-bold tracking-[0.22em]">
              LOOPGUARD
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
