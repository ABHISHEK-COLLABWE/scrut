import Link from "next/link";
import type { CSSProperties } from "react";
import Icon from "@/components/Icon";
import SiteHeader from "@/components/SiteHeader";
import Reveal from "@/components/landing/Reveal";
import Faq from "@/components/landing/Faq";
import ActivityLog from "@/components/landing/ActivityLog";

/**
 * The landing — rebuilt on the AgenForce pattern (ui.aceternity.com/templates/
 * agenforce-marketing-template): white ground, near-black type, Manrope over
 * Inter, hairline neutral surfaces, and motion where it earns its place —
 * 3D-tilted screenshots dissolving into the page, an orbiting red-team
 * instrument, a per-character typewriter, and Intersection-Observer reveals.
 *
 * Scoped entirely under `.landing` (tokens) / `lf-` (signatures); the app
 * pages keep their own light scope untouched. The shared header CTA re-skins
 * dark via the --hero-blue override inside .landing.
 */

const PIPELINE = ["Gitleaks", "Semgrep", "ESLint SAST", "npm audit", "Nuclei", "Arcjet"];

const FEATURES = [
  {
    icon: "key" as const,
    title: "Secrets, caught at the door",
    body: "gitleaks sweeps every file the moment it lands — 30+ detectors for keys, tokens and .env dumps, each finding pinned to the exact line that leaked it.",
    anno: "30+ detectors · line-level evidence",
  },
  {
    icon: "code" as const,
    title: "Static analysis, not lint theater",
    body: "ESLint security rules plus Semgrep trace sinks from user input to dangerous calls — cross-site scripting, injection and SSRF shown as a path, not a warning.",
    anno: "sink-to-source paths on every finding",
  },
  {
    icon: "database" as const,
    title: "Dependencies, cross-checked",
    body: "npm audit against the advisory database. A transitive package carrying a critical CVE gets named, versioned and pinned — with the upgrade that closes it.",
    anno: "advisory db · transitive-aware",
  },
];

const GUARDRAILS = [
  "no hardcoded secrets",
  "authz on every route",
  "parameterized queries",
  "CSP configured",
  "input validated at the edge",
  "secrets rotated, not redacted",
  "dependencies pinned",
  "no debug endpoints in prod",
];

const TRANSCRIPT = [
  { ts: "14:02:11", tag: "SCANNER", msg: "unpacked vuln-app.zip — 214 files" },
  { ts: "14:02:14", tag: "SCANNER", msg: "gitleaks → 3 hardcoded secrets" },
  { ts: "14:02:19", tag: "RT-01", msg: "staged SSRF payload → /api/scan?url=" },
  { ts: "14:02:24", tag: "RT-02", msg: "auth bypass confirmed on /dashboard" },
  { ts: "14:02:38", tag: "JUDGE", msg: "panel merged → 9 findings · risk 78" },
];

const FOOTER_COLS = [
  {
    title: "Product",
    links: [
      { label: "Features", href: "#features" },
      { label: "The report", href: "#product" },
      { label: "Pricing", href: "#pricing" },
      { label: "FAQs", href: "#faqs" },
    ],
  },
  {
    title: "Try it",
    links: [
      { label: "Live demo", href: "/scan/demo" },
      { label: "Dashboard", href: "/dashboard" },
      { label: "Start a free scan", href: "/dashboard" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "GitHub", href: "https://github.com/ABHISHEK-COLLABWE/loopguard" },
      { label: "Report an issue", href: "https://github.com/ABHISHEK-COLLABWE/loopguard/issues" },
    ],
  },
];

/* Severity dots for the orbit cell — AgenForce status colours. */
const ORBIT_DOTS = [
  { angle: "0deg", radius: "95px", dot: "#FB2C36", duration: "13s" },
  { angle: "120deg", radius: "95px", dot: "#EDB200", duration: "13s" },
  { angle: "240deg", radius: "95px", dot: "#00C758", duration: "13s" },
  { angle: "40deg", radius: "150px", dot: "#0A0A0A", duration: "21s" },
  { angle: "180deg", radius: "150px", dot: "#A1A1AA", duration: "21s" },
];

function SectionHead({
  kicker,
  title,
  sub,
}: {
  kicker: string;
  title: string;
  sub?: string;
}) {
  return (
    <Reveal className="mx-auto max-w-2xl text-center">
      <p className="text-[13px] font-semibold uppercase tracking-[0.14em] text-[#71717A]">
        {kicker}
      </p>
      <h2 className="mt-3 font-display text-[clamp(30px,3.8vw,44px)] font-extrabold leading-[1.1] tracking-[-0.03em] text-[#0A0A0A]">
        {title}
      </h2>
      {sub && <p className="mt-4 text-[16px] leading-relaxed text-[#6B7280]">{sub}</p>}
    </Reveal>
  );
}

export default function Landing() {
  return (
    <main className="landing relative min-h-screen bg-white text-[#0A0A0A]">
      <SiteHeader
        overlay
        nav={[
          { label: "Features", href: "#features" },
          { label: "Product", href: "#product" },
          { label: "FAQs", href: "#faqs" },
          { label: "Pricing", href: "#pricing" },
        ]}
      />

      {/* ---------------------------------------------------------- */}
      {/* Hero — claim centred, then the two tilted panels dissolving  */}
      {/* into the page.                                               */}
      {/* ---------------------------------------------------------- */}
      <section className="relative overflow-hidden px-6 pb-6 pt-36 text-center md:pt-44">
        <div className="lf-grid-bg" aria-hidden="true" />

        <Reveal>
          <Link
            href="/scan/demo"
            className="lf-badge group"
          >
            <span className="lf-badge-dot" aria-hidden="true" />
            Live — watch the engine attack a real app
            <Icon
              name="arrow-right"
              size={14}
              className="text-[#71717A] transition-transform group-hover:translate-x-0.5"
            />
          </Link>
        </Reveal>

        <Reveal delay={90}>
          <h1 className="mx-auto mt-7 max-w-[1100px] font-display text-[clamp(40px,5.2vw,64px)] font-extrabold leading-[1.06] tracking-[-0.035em] text-[#0A0A0A]">
            Security review built{" "}
            <br className="hidden md:block" />
            for the way you vibe-code.
          </h1>
        </Reveal>

        <Reveal delay={180}>
          <p className="mx-auto mt-6 max-w-[620px] text-[17px] leading-relaxed text-[#6B7280]">
            Point Secura at your repo and a panel of AI agents — scanners, a
            red team, a blue team and a judge — returns a prioritized report
            with a fix for every finding. In minutes, not sprints.
          </p>
        </Reveal>

        <Reveal delay={260}>
          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <Link href="/dashboard" className="lf-btn lf-btn-dark">
              Start your free scan
              <Icon name="arrow-right" size={16} />
            </Link>
            <Link href="/scan/demo" className="lf-btn lf-btn-outline">
              View a live report
            </Link>
          </div>
        </Reveal>

        {/* The proof: two panels tilted over a perspective stage, fading
            into the page at the bottom edge. Plan B while the preview
            window is hidden — the dashboard capture doubles as the report
            capture, cropped differently. */}
        <div className="relative mx-auto mt-2 max-w-6xl">
          <div className="lf-stage">
            <div className="lf-shot lf-shot-a">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/dashboard-live.png" alt="Secura dashboard with live scan" />
            </div>
            <div className="lf-shot lf-shot-b">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/dashboard-live.png"
                alt="Secura report with findings"
                style={{ objectPosition: "center 30%" }}
              />
            </div>
            <div className="lf-stage-fade" aria-hidden="true" />
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------- */}
      {/* Logo cloud — the real pipeline, muted until hovered.         */}
      {/* ---------------------------------------------------------- */}
      <section className="px-6 pb-10 pt-16">
        <Reveal>
          <p className="text-center text-[13.5px] font-medium text-[#71717A]">
            Every scan runs the same instrumented pipeline — these, for real:
          </p>
          <div className="lf-logos mt-8">
            {PIPELINE.map((name) => (
              <span key={name} className="lf-logo">
                {name}
              </span>
            ))}
          </div>
        </Reveal>
      </section>

      {/* ---------------------------------------------------------- */}
      {/* Features — three cards.                                      */}
      {/* ---------------------------------------------------------- */}
      <section id="features" className="scroll-mt-24 px-6 pt-24">
        <SectionHead
          kicker="What runs"
          title="Three instruments. One verdict."
          sub="Deterministic scanners do the sweeping; the agents do the thinking. Every scan runs all three — no add-ons, no upsells."
        />
        <div className="mx-auto mt-12 grid max-w-6xl gap-4 md:grid-cols-3">
          {FEATURES.map((f, i) => (
            <Reveal key={f.title} delay={i * 90}>
              <div className="lf-card flex h-full flex-col p-7 text-left">
                <div className="lf-iconbox">
                  <Icon name={f.icon} size={20} />
                </div>
                <h3 className="mt-5 font-display text-[17px] font-bold tracking-[-0.01em] text-[#0A0A0A]">
                  {f.title}
                </h3>
                <p className="mt-2 flex-1 text-[14px] leading-relaxed text-[#6B7280]">{f.body}</p>
                <p className="mt-5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#A1A1AA]">
                  {f.anno}
                </p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>

      {/* ---------------------------------------------------------- */}
      {/* The report — 2x2 grid, one cell orbits.                      */}
      {/* ---------------------------------------------------------- */}
      <section id="product" className="scroll-mt-24 px-6 pt-28">
        <SectionHead
          kicker="The report"
          title="Everything the agents did, on one page."
          sub="Not a list of warnings — a verdict. Risk score, severity mix, the full transcript, and a fix prompt waiting next to every finding."
        />
        <div className="mx-auto mt-12 grid max-w-6xl gap-4 lg:grid-cols-2">
          {/* Orbit cell */}
          <Reveal>
            <div className="lf-cell flex min-h-[340px] flex-col text-left">
              <div className="relative z-10">
                <h3 className="font-display text-[17px] font-bold text-[#0A0A0A]">
                  The red team, drawn
                </h3>
                <p className="mt-1.5 max-w-[38ch] text-[14px] leading-relaxed text-[#6B7280]">
                  Severity dots ride orbits while the shield holds — the sweep,
                  rendered once so you never open the log to understand it.
                </p>
              </div>
              <div className="lf-orbit" aria-hidden="true">
                <div className="lf-orbit-ring" style={{ width: 190 }} />
                <div className="lf-orbit-ring" style={{ width: 300 }} />
                {ORBIT_DOTS.map((d, i) => (
                  <span
                    key={i}
                    className="lf-orbit-dot"
                    style={
                      {
                        "--orbit-angle": d.angle,
                        "--orbit-radius": d.radius,
                        "--dot": d.dot,
                        "--orbit-duration": d.duration,
                      } as CSSProperties
                    }
                  />
                ))}
              </div>
              <div
                className="absolute left-1/2 top-1/2 z-10 -translate-x-1/2 -translate-y-1/2"
                aria-hidden="true"
              >
                <div className="lf-iconbox !h-14 !w-14 rounded-2xl">
                  <Icon name="shield" size={26} />
                </div>
              </div>
            </div>
          </Reveal>

          {/* Transcript cell */}
          <Reveal delay={90}>
            <div className="lf-cell flex min-h-[340px] flex-col text-left">
              <h3 className="font-display text-[17px] font-bold text-[#0A0A0A]">
                A transcript, not a black box
              </h3>
              <p className="mt-1.5 max-w-[38ch] text-[14px] leading-relaxed text-[#6B7280]">
                What ran, when, and what it said — the same stream the live
                demo shows, frozen into the report.
              </p>
              <div className="lf-log mt-6 flex-1 rounded-xl border border-[#E5E5E5] bg-white p-4">
                {TRANSCRIPT.map((l) => (
                  <div key={l.ts} className="grid grid-cols-[64px_66px_minmax(0,1fr)] gap-3">
                    <span className="ts">{l.ts}</span>
                    <span className="tag">{l.tag}</span>
                    <span className="msg">{l.msg}</span>
                  </div>
                ))}
              </div>
            </div>
          </Reveal>

          {/* Risk dial cell */}
          <Reveal>
            <div className="lf-cell flex min-h-[340px] flex-col text-left">
              <h3 className="font-display text-[17px] font-bold text-[#0A0A0A]">
                Risk, quantified
              </h3>
              <p className="mt-1.5 max-w-[38ch] text-[14px] leading-relaxed text-[#6B7280]">
                One number to triage by, backed by the severity mix that
                produced it — so 78 means something.
              </p>
              <div className="flex flex-1 flex-wrap items-center justify-center gap-5 py-4">
                <div
                  className="ring-gauge"
                  style={
                    {
                      "--ring-pct": 78,
                      "--ring-color": "#171717",
                      "--ring-size": "190px",
                    } as CSSProperties
                  }
                >
                  <div className="ring-hole">
                    <span className="num text-[44px] text-[#0A0A0A]">78</span>
                    <span className="mt-1 text-[12px] text-[#71717A]">risk / 100</span>
                  </div>
                </div>
                <div className="flex flex-col gap-2.5">
                  <span className="chip chip-critical">critical · 2</span>
                  <span className="chip chip-high">high · 5</span>
                  <span className="chip chip-medium">medium · 7</span>
                  <span className="chip chip-low">low · 9</span>
                </div>
              </div>
            </div>
          </Reveal>

          {/* Fix prompt cell */}
          <Reveal delay={90}>
            <div className="lf-cell flex min-h-[340px] flex-col text-left">
              <h3 className="font-display text-[17px] font-bold text-[#0A0A0A]">
                Fixes, ready to paste
              </h3>
              <p className="mt-1.5 max-w-[38ch] text-[14px] leading-relaxed text-[#6B7280]">
                Every finding ships with a prompt written for your stack —
                hand it to the same AI that wrote the bug.
              </p>
              <div className="mt-6 flex-1 rounded-xl bg-[#171717] p-4 text-left font-mono text-[12px] leading-[1.75]">
                <div className="flex items-center justify-between text-[10.5px] uppercase tracking-[0.12em] text-[#71717A]">
                  <span>fix-prompt.md</span>
                  <Icon name="copy" size={13} />
                </div>
                <div className="mt-3 text-[#8A8A93]">
                  <span className="text-[#F87171]">- const API_KEY = &quot;sk-live-9f3…&quot;</span>
                  <br />
                  <span className="text-[#4ADE80]">+ const API_KEY = process.env.API_KEY;</span>
                  <br />
                  <span className="text-[#4ADE80]">+ // then rotate the leaked key now</span>
                </div>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ---------------------------------------------------------- */}
      {/* Audit trail — typewriter + guardrail tag cloud.              */}
      {/* ---------------------------------------------------------- */}
      <section className="px-6 pt-28">
        <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-2">
          <Reveal>
            <div className="text-left">
              <p className="text-[13px] font-semibold uppercase tracking-[0.14em] text-[#71717A]">
                Audit trail
              </p>
              <h2 className="mt-3 font-display text-[clamp(30px,3.8vw,44px)] font-extrabold leading-[1.1] tracking-[-0.03em] text-[#0A0A0A]">
                Every claim leaves a paper trail.
              </h2>
              <p className="mt-4 max-w-[52ch] text-[16px] leading-relaxed text-[#6B7280]">
                The agents show their work: what ran, what it found, what was
                refuted and why. Nothing is asserted that wasn&apos;t observed —
                the log is the receipt.
              </p>
              <div className="mt-8 flex flex-wrap gap-2.5">
                {GUARDRAILS.map((t) => (
                  <span key={t} className="lf-tag">
                    <i aria-hidden="true" />
                    {t}
                  </span>
                ))}
              </div>
            </div>
          </Reveal>
          <Reveal delay={120}>
            <div className="lf-card p-5 text-left">
              <div className="mb-3 flex items-center justify-between font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#A1A1AA]">
                <span>audit.log — run #4127</span>
                <span>streaming</span>
              </div>
              <ActivityLog />
            </div>
          </Reveal>
        </div>
      </section>

      {/* ---------------------------------------------------------- */}
      {/* Bento — shipping-shaped extras.                              */}
      {/* ---------------------------------------------------------- */}
      <section className="px-6 pt-28">
        <SectionHead
          kicker="Around the scan"
          title="Made for the vibe-coding era."
          sub="The parts that make a security report usable the morning after a build session."
        />
        <div className="mx-auto mt-12 grid max-w-6xl gap-4 md:grid-cols-3">
          <Reveal className="md:col-span-2">
            <div className="lf-card flex h-full flex-col p-7 text-left">
              <h3 className="font-display text-[17px] font-bold text-[#0A0A0A]">
                GitHub import, zero config
              </h3>
              <p className="mt-1.5 max-w-[52ch] text-[14px] leading-relaxed text-[#6B7280]">
                Paste a repo URL — the pipeline clones, unpacks and runs
                everything, and guards the zip against bombs before it opens.
              </p>
              <div className="mt-6 flex flex-1 items-center">
                <div className="flex w-full flex-wrap items-center gap-3 rounded-xl border border-[#E5E5E5] bg-white px-4 py-3.5">
                  <span className="truncate font-mono text-[12.5px] text-[#0A0A0A]">
                    github.com/you/your-app
                  </span>
                  <span className="ml-auto flex items-center gap-2 font-mono text-[11.5px] text-[#71717A]">
                    cloned · 38.2 MB
                    <Icon name="check" size={14} className="text-[#00C758]" />
                  </span>
                </div>
              </div>
            </div>
          </Reveal>
          <Reveal delay={90}>
            <div className="lf-card flex h-full flex-col p-7 text-left">
              <div className="lf-iconbox">
                <Icon name="file-text" size={20} />
              </div>
              <h3 className="mt-5 font-display text-[17px] font-bold text-[#0A0A0A]">
                Reports a client will accept
              </h3>
              <p className="mt-2 flex-1 text-[14px] leading-relaxed text-[#6B7280]">
                Export as PDF or markdown, severity-ordered, evidence-linked.
              </p>
              <div className="mt-5 flex gap-2">
                <span className="rounded-md border border-[#E5E5E5] bg-white px-2.5 py-1 font-mono text-[11px] text-[#52525B]">
                  report.pdf
                </span>
                <span className="rounded-md border border-[#E5E5E5] bg-white px-2.5 py-1 font-mono text-[11px] text-[#52525B]">
                  report.md
                </span>
              </div>
            </div>
          </Reveal>
          <Reveal delay={60}>
            <div className="lf-card flex h-full flex-col p-7 text-left md:col-span-1">
              <div className="lf-iconbox">
                <Icon name="shield-check" size={20} />
              </div>
              <h3 className="mt-5 font-display text-[17px] font-bold text-[#0A0A0A]">
                Your code, on your terms
              </h3>
              <p className="mt-2 flex-1 text-[14px] leading-relaxed text-[#6B7280]">
                Encrypted in transit, auto-deleted after the retention window,
                and deletable by you at any time — with the cascade to prove
                it.
              </p>
              <p className="mt-5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#A1A1AA]">
                retention · auto-delete · row-level security
              </p>
            </div>
          </Reveal>
          <Reveal delay={150} className="md:col-span-2">
            <div className="lf-card flex h-full flex-col justify-between gap-6 p-7 text-left sm:flex-row sm:items-center">
              <div>
                <h3 className="font-display text-[17px] font-bold text-[#0A0A0A]">
                  Built for builds that happened tonight
                </h3>
                <p className="mt-1.5 max-w-[46ch] text-[14px] leading-relaxed text-[#6B7280]">
                  No agents to install, no CI wiring to learn — the dashboard
                  is the product. Scan, read, fix, rescan.
                </p>
              </div>
              <Link
                href="/dashboard"
                className="lf-btn lf-btn-dark shrink-0 !py-3 !text-[14px]"
              >
                Open the dashboard
                <Icon name="arrow-right" size={15} />
              </Link>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ---------------------------------------------------------- */}
      {/* Pricing — Free + Pro (dark), the AgenForce card treatment.   */}
      {/* ---------------------------------------------------------- */}
      <section id="pricing" className="scroll-mt-24 px-6 pt-28">
        <SectionHead
          kicker="Pricing"
          title="Simple while we're in beta."
          sub="Start free, forever if you want. Pro is the same engine with the throttle off."
        />
        <div className="mx-auto mt-12 grid max-w-3xl gap-4 md:grid-cols-2">
          <Reveal>
            <div className="lf-card flex h-full flex-col p-8 text-left">
              <p className="text-[13px] font-semibold uppercase tracking-[0.12em] text-[#71717A]">
                Free
              </p>
              <div className="mt-3 flex items-baseline gap-1.5">
                <span className="num text-[44px] text-[#0A0A0A]">$0</span>
                <span className="text-[14px] text-[#71717A]">/month</span>
              </div>
              <ul className="mt-6 flex flex-1 flex-col gap-2.5 text-[14px] text-[#52525B]">
                {[
                  "3 full scans a month",
                  "Secrets + SAST + dependency audit",
                  "Full interactive report",
                  "Fix prompts for every finding",
                ].map((f) => (
                  <li key={f} className="flex gap-2.5">
                    <Icon name="check" size={16} className="mt-0.5 shrink-0 text-[#00C758]" />
                    {f}
                  </li>
                ))}
              </ul>
              <Link href="/dashboard" className="lf-btn lf-btn-outline mt-8 w-full">
                Start free
              </Link>
            </div>
          </Reveal>
          <Reveal delay={90}>
            <div className="flex h-full flex-col rounded-[18px] border border-[#171717] bg-[#171717] p-8 text-left shadow-[0_24px_60px_-30px_rgba(10,10,10,0.5)]">
              <p className="text-[13px] font-semibold uppercase tracking-[0.12em] text-white/60">
                Pro
              </p>
              <div className="mt-3 flex items-baseline gap-1.5">
                <span className="num text-[44px] text-white">$19</span>
                <span className="text-[14px] text-white/60">/month</span>
              </div>
              <ul className="mt-6 flex flex-1 flex-col gap-2.5 text-[14px] text-white/75">
                {[
                  "Unlimited scans",
                  "AI red team + blue team panel",
                  "PDF + markdown export",
                  "Deeper dynamic testing",
                ].map((f) => (
                  <li key={f} className="flex gap-2.5">
                    <Icon name="check" size={16} className="mt-0.5 shrink-0 text-[#00C758]" />
                    {f}
                  </li>
                ))}
              </ul>
              <Link
                href="/pricing"
                className="mt-8 inline-flex w-full items-center justify-center rounded-[10px] bg-white px-6 py-3 font-display text-[15px] font-semibold text-[#171717] transition-colors hover:bg-[#F5F5F5]"
              >
                Join the waitlist
              </Link>
            </div>
          </Reveal>
        </div>
        <Reveal delay={160}>
          <p className="mt-6 text-center text-[13.5px] text-[#71717A]">
            Pro is invite-only while we scale the red-team fleet.{" "}
            <Link href="/pricing" className="font-semibold text-[#0A0A0A] underline-offset-4 hover:underline">
              Full plan details →
            </Link>
          </p>
        </Reveal>
      </section>

      {/* ---------------------------------------------------------- */}
      {/* FAQ.                                                         */}
      {/* ---------------------------------------------------------- */}
      <section id="faqs" className="scroll-mt-24 px-6 pt-28">
        <SectionHead kicker="FAQ" title="Questions, answered." />
        <Reveal delay={100} className="mt-12">
          <Faq />
        </Reveal>
      </section>

      {/* ---------------------------------------------------------- */}
      {/* Closing CTA.                                                 */}
      {/* ---------------------------------------------------------- */}
      <section className="px-6 pb-24 pt-28 text-center">
        <Reveal>
          <h2 className="mx-auto max-w-3xl font-display text-[clamp(34px,4.6vw,54px)] font-extrabold leading-[1.06] tracking-[-0.03em] text-[#0A0A0A]">
            Find what your vibe-coded app leaks.
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-[16px] leading-relaxed text-[#6B7280]">
            Free, three scans a month, no card. Your first report in minutes.
          </p>
          <Link href="/dashboard" className="lf-btn lf-btn-dark mt-8">
            Run your first scan
            <Icon name="arrow-right" size={16} />
          </Link>
        </Reveal>
      </section>

      {/* ---------------------------------------------------------- */}
      {/* Landing footer — its own chrome, grid lines radiating up.    */}
      {/* ---------------------------------------------------------- */}
      <footer className="lf-footer px-6 pb-10 pt-16">
        <div className="lf-footer-lines" aria-hidden="true" />
        <div className="relative mx-auto grid max-w-6xl gap-12 md:grid-cols-[1.5fr_1fr_1fr_1fr]">
          <div>
            <Link href="/" className="flex items-center gap-2.5 text-[#0A0A0A]" aria-label="Secura home">
              <svg viewBox="0 0 44 44" width={20} height={20} aria-hidden="true">
                <path
                  d="M37.84 19.77A16 16 0 1 1 36.73 28.25"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="6.5"
                  strokeLinecap="round"
                />
                <path d="M22 10v24" stroke="currentColor" strokeWidth="6.5" strokeLinecap="round" />
              </svg>
              <span className="font-display text-[15px] font-bold tracking-[0.14em]">SECURA</span>
            </Link>
            <p className="mt-4 max-w-[32ch] text-[14px] leading-relaxed text-[#6B7280]">
              Security review for apps built by AI — scanners, red team, blue
              team, judge, one report.
            </p>
          </div>
          {FOOTER_COLS.map((col) => (
            <div key={col.title}>
              <p className="text-[13px] font-semibold uppercase tracking-[0.12em] text-[#0A0A0A]">
                {col.title}
              </p>
              <ul className="mt-4 flex flex-col gap-2.5 text-[14px] text-[#6B7280]">
                {col.links.map((l) => (
                  <li key={l.label}>
                    {l.href.startsWith("#") ? (
                      <Link href={l.href} className="transition-colors hover:text-[#0A0A0A]">
                        {l.label}
                      </Link>
                    ) : (
                      <a
                        href={l.href}
                        className="transition-colors hover:text-[#0A0A0A]"
                        {...(l.href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}
                      >
                        {l.label}
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="relative mx-auto mt-14 flex max-w-6xl flex-wrap items-center justify-between gap-4 border-t border-[#E5E5E5] pt-6">
          <span className="text-[13px] text-[#71717A]">© 2026 Secura. Built for the vibe-coding era.</span>
          <span className="font-mono text-[10.5px] uppercase tracking-[0.14em] text-[#A1A1AA]">
            secrets / sast / deps / dast — one pass
          </span>
        </div>
      </footer>
    </main>
  );
}
