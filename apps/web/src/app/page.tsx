import type { Metadata } from "next";
import Link from "next/link";
import Icon from "@/components/Icon";
import type { IconName } from "@/components/Icon";
import HoverPrefetchLink from "@/components/HoverPrefetchLink";
import JsonLd from "@/components/JsonLd";
import SiteHeader from "@/components/SiteHeader";
import Reveal from "@/components/landing/Reveal";
import Faq from "@/components/landing/Faq";
import ProPlanCard from "@/components/landing/ProPlanCard";
import { yearlyPlanAvailable } from "@/lib/billing";
import { FAQ_ITEMS } from "@/lib/faq";
import {
  SITE_DESCRIPTION,
  SITE_TITLE,
  faqPageNode,
  graph,
  organizationNode,
  pageMetadata,
  softwareApplicationNode,
  webPageNode,
  websiteNode,
} from "@/lib/seo";

/**
 * The landing — rebuilt on the AgenForce pattern (ui.aceternity.com/templates/
 * agenforce-marketing-template): white ground, near-black type, Manrope over
 * Inter, hairline neutral surfaces, and motion where it earns its place —
 * 3D-tilted screenshots dissolving into the page, an orbiting red-team
 * instrument, a per-character typewriter, and Intersection-Observer reveals.
 *
 * Scoped entirely under `.landing` (tokens) / `lf-` (signatures); the app
 * pages keep their own light scope untouched. Marketing CTAs re-skin dark
 * via the --hero-blue override inside .landing.
 */

const STACK = [
  { name: "Clerk", role: "auth + sessions", logo: "/logos/clerk.svg" },
  { name: "Supabase", role: "postgres + rls", logo: "/logos/supabase.svg" },
  { name: "Arcjet", role: "bot protection", logo: "/logos/arcjet.png" },
  { name: "Vercel", role: "edge hosting", logo: "/logos/vercel.svg" },
];

const REPORT_POINTS: { title: string; body: string; icon: IconName }[] = [
  {
    title: "The red team, drawn",
    body: "Severity dots ride orbits while the shield holds — the sweep, rendered once.",
    icon: "target",
  },
  {
    title: "A transcript, not a black box",
    body: "What ran, when, and what it said, frozen into the report.",
    icon: "file-text",
  },
  {
    title: "Risk, quantified",
    body: "One number to triage by, backed by the severity mix behind it.",
    icon: "activity",
  },
  {
    title: "Fixes, ready to paste",
    body: "A prompt written for your stack, next to every finding.",
    icon: "bolt",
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

const FOOTER_COLS = [
  {
    title: "Product",
    links: [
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

export const metadata: Metadata = pageMetadata({
  path: "/",
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
});

// One entity graph for the whole product: Organization, site, application,
// this page, and the FAQ in the words the accordion actually renders.
const HOME_GRAPH = graph(
  organizationNode(),
  websiteNode(),
  softwareApplicationNode(),
  webPageNode({
    path: "/",
    name: SITE_TITLE,
    description: SITE_DESCRIPTION,
    aboutApplication: true,
  }),
  faqPageNode(FAQ_ITEMS)
);

const FREE_FEATURES = [
  "1 scan per day, refills at midnight UTC",
  "Full report: secrets, SAST, dependencies",
  "AI-written fix prompts for every finding",
  "Private reports on your account",
];

const PRO_FEATURES = [
  "Unlimited scans",
  "Live URL scans of a deployed app",
  "Everything in Free",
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

/** A hairline check, so the plan lists read as one system. */
function Feature({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2.5 text-[13.5px] leading-relaxed text-[#3F3F46]">
      <svg
        viewBox="0 0 16 16"
        width={14}
        height={14}
        aria-hidden="true"
        className="mt-[3px] shrink-0"
      >
        <path
          d="M3.5 8.5l3 3 6-7"
          fill="none"
          stroke="#A1A1AA"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      {children}
    </li>
  );
}

export default function Landing() {
  // Build-time: with no annual Dodo product there is nothing to sell, so the
  // card shows one price instead of a toggle that cannot check out.
  const yearlyAvailable = yearlyPlanAvailable();

  return (
    <main className="landing relative min-h-screen bg-white text-[#0A0A0A]">
      <JsonLd data={HOME_GRAPH} />
      <SiteHeader
        overlay
        nav={[
          { label: "Product", href: "#product" },
          { label: "Pricing", href: "#pricing" },
          { label: "FAQs", href: "#faqs" },
        ]}
      />

      {/* ---------------------------------------------------------- */}
      {/* Hero — left-aligned claim and CTAs on the reference's grid,  */}
      {/* then the slanted dashboard running off the right edge.       */}
      {/* ---------------------------------------------------------- */}
      <section className="relative overflow-hidden pb-10 pt-28 sm:pt-32 md:pt-36">
        <div className="lf-grid-bg" aria-hidden="true" />

        <div className="mx-auto max-w-6xl px-6">
          <Reveal delay={90}>
            <h1 className="max-w-[900px] font-display text-[clamp(40px,5.2vw,64px)] font-extrabold leading-[1.06] tracking-[-0.035em] text-[#0A0A0A]">
              Security review built{" "}
              <br className="hidden md:block" />
              for the way you vibe-code.
            </h1>
          </Reveal>

          <Reveal delay={180}>
            <p className="mt-6 max-w-[560px] text-[17px] leading-relaxed text-[#6B7280]">
              Point Secura at your repo and a panel of AI agents — scanners, a
              red team, a blue team and a judge — returns a prioritized report
              with a fix for every finding. In minutes, not sprints.
            </p>
          </Reveal>

          {/* The reference's CTA row: one filled primary, one borderless
              text button, both left-aligned under the copy. Both prefetch on
              hover-intent: the primary's destination is the dynamic dashboard
              render, the ghost's is a full demo report. */}
          <Reveal delay={260}>
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
              <HoverPrefetchLink href="/dashboard" className="lf-btn lf-btn-dark">
                Start your free scan
                <Icon name="arrow-right" size={16} />
              </HoverPrefetchLink>
              <HoverPrefetchLink href="/scan/demo" className="lf-btn lf-btn-ghost">
                <span className="lf-live-dot" aria-hidden="true" />
                View a live report
              </HoverPrefetchLink>
            </div>
          </Reveal>
        </div>

        {/* Outside the measured column on purpose: the proof starts on the
            headline's gutter and runs off the right edge, so the dashboard is
            cropped by the viewport instead of ending inside the page. */}
        <div className="lf-stage-wrap">
          <div className="lf-stage">
            <div className="lf-shot-back" aria-hidden="true">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/dashboard-live.webp?v=light3" alt="" />
            </div>
            <div className="lf-shot-front">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/dashboard-live.webp?v=light3" alt="Secura dashboard with live scan" />
            </div>
            <div className="lf-stage-blur" aria-hidden="true" />
            <div className="lf-stage-fade" aria-hidden="true" />
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------- */}
      {/* Security stack — the services this app itself runs on.       */}
      {/* ---------------------------------------------------------- */}
      <section className="px-6 pb-6 pt-12">
        <Reveal>
          <div className="mx-auto w-full max-w-4xl">
            <p className="text-center font-mono text-[10.5px] uppercase tracking-[0.16em] text-[#A1A1AA]">
              Secured by
            </p>
            <p className="sr-only">
              Secured by Clerk, Supabase, Arcjet and Vercel.
            </p>
            <div className="lf-marquee mt-7" aria-hidden="true">
              <div className="lf-marquee-track">
                {[0, 1, 2, 3].map((copy) => (
                  <div className="lf-marquee-group" key={copy}>
                    {STACK.map((tool) => (
                      <span key={`${copy}-${tool.name}`} className="lf-logo">
                        <span className="lf-logo-mark">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={tool.logo} alt="" />
                        </span>
                        <span className="lf-logo-text">
                          {tool.name}
                          <i>{tool.role}</i>
                        </span>
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </Reveal>
      </section>

      {/* ---------------------------------------------------------- */}
      {/* The report — the demo as the bento's anchor tile, the four    */}
      {/* things it renders as the smaller tiles around it.             */}
      {/* ---------------------------------------------------------- */}
      <section id="product" className="scroll-mt-24 px-6 pb-2 pt-14 md:pt-16">
        <div className="mx-auto max-w-6xl">
          <Reveal>
            <p className="text-[13px] font-semibold uppercase tracking-[0.14em] text-[#71717A]">
              The report
            </p>
            <h2 className="mt-3 max-w-[20ch] font-display text-[clamp(30px,3.6vw,42px)] font-extrabold leading-[1.1] tracking-[-0.03em] text-[#0A0A0A]">
              Everything the agents did, on one page.
            </h2>
            <p className="mt-4 max-w-[58ch] text-[16px] leading-relaxed text-[#6B7280]">
              Not a list of warnings — a verdict. Risk score, severity mix, the
              full transcript, and a fix prompt waiting next to every finding.
            </p>
          </Reveal>

          <div className="mt-9 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Reveal className="sm:col-span-2 lg:col-span-2 lg:row-span-2">
              <div className="flex h-full items-start">
                {/* Cut from the source's 5.3 s of picture, then the last frame
                    is held ~1.6 s so the loop rests on the finished map instead
                    of snapping or running into the export's black tail. */}
                <figure className="lf-monitor w-full">
                  {/* The clip sits behind the cutout, so the bezel shapes it —
                      no rectangle, no frame of our own. */}
                  <div className="lf-monitor-screen">
                    <video
                      autoPlay
                      muted
                      loop
                      playsInline
                      preload="auto"
                      poster="/secura-demo-poster-wide.jpg?v=3"
                      aria-label="A Secura scan, from the zip drop to the finished report"
                    >
                      <source src="/secura-demo-wide.mp4?v=3" type="video/mp4" />
                    </video>
                  </div>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img className="lf-monitor-frame" src="/monitor-flat.webp?v=1" alt="" aria-hidden="true" />
                </figure>
              </div>
            </Reveal>

            {REPORT_POINTS.map((point, index) => (
              <Reveal key={point.title} delay={60 + index * 70} className="h-full">
                <div className="lf-card flex h-full flex-col gap-4 p-6 text-left">
                  <span className="lf-iconbox">
                    <Icon name={point.icon} size={18} />
                  </span>
                  <div>
                    <p className="font-display text-[15.5px] font-bold text-[#0A0A0A]">
                      {point.title}
                    </p>
                    <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#6B7280]">
                      {point.body}
                    </p>
                  </div>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------------- */}
      {/* Audit trail — the claims, with the guardrails behind them.   */}
      {/* ---------------------------------------------------------- */}
      <section className="px-6 pt-28">
        <Reveal>
          <div className="mx-auto max-w-3xl text-center">
            <p className="text-[13px] font-semibold uppercase tracking-[0.14em] text-[#71717A]">
              Audit trail
            </p>
            <h2 className="mt-3 font-display text-[clamp(30px,3.8vw,44px)] font-extrabold leading-[1.1] tracking-[-0.03em] text-[#0A0A0A]">
              Every claim leaves a paper trail.
            </h2>
            <p className="mx-auto mt-4 max-w-[58ch] text-[16px] leading-relaxed text-[#6B7280]">
              The agents show their work: what ran, what it found, what was
              refuted and why. Nothing is asserted that wasn&apos;t observed —
              the log is the receipt.
            </p>
            <div className="mx-auto mt-8 flex max-w-[600px] flex-wrap justify-center gap-2.5">
              {GUARDRAILS.map((t) => (
                <span key={t} className="lf-tag">
                  {t}
                </span>
              ))}
            </div>
          </div>
        </Reveal>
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
      {/* Pricing — Clerk signs you in; Dodo takes the money. The      */}
      {/* subscription comes back as a webhook, never as a client flag. */}
      {/* ---------------------------------------------------------- */}
      <section id="pricing" className="scroll-mt-24 px-6 pt-28">
        <SectionHead
          kicker="Pricing"
          title="Start free. Pro when you ship."
          sub="Free gets one scan a day; Pro lifts the cap and adds live URL scans — cancel any time."
        />
        <div className="mx-auto mt-12 grid max-w-4xl gap-5 md:grid-cols-2">
          <Reveal className="h-full">
            <div className="flex h-full flex-col rounded-2xl border border-[#E5E5E5] bg-white p-7 text-left">
              <p className="font-display text-[15px] font-bold text-[#0A0A0A]">Free</p>
              <p className="mt-4 flex items-baseline gap-1.5">
                <span className="font-display text-[38px] font-extrabold leading-none tracking-[-0.03em] text-[#0A0A0A]">
                  $0
                </span>
                <span className="text-[13px] font-medium text-[#71717A]">forever</span>
              </p>
              <p className="mt-2.5 text-[13.5px] leading-relaxed text-[#6B7280]">
                The whole report, once a day.
              </p>
              <ul className="mt-6 flex flex-1 flex-col gap-3">
                {FREE_FEATURES.map((feature) => (
                  <Feature key={feature}>{feature}</Feature>
                ))}
              </ul>
              <Link href="/dashboard" className="lf-btn lf-btn-outline mt-7 w-full">
                Start scanning free
              </Link>
            </div>
          </Reveal>

          <Reveal delay={100} className="h-full">
            <div className="relative h-full rounded-2xl border border-[#0A0A0A] bg-white shadow-[0_24px_60px_-40px_rgba(10,10,10,0.45)]">
              <ProPlanCard
                yearlyAvailable={yearlyAvailable}
                features={PRO_FEATURES}
              />
            </div>
          </Reveal>
        </div>
        <p className="mx-auto mt-6 max-w-4xl text-center text-[12.5px] leading-relaxed text-[#71717A]">
          Payments handled by Dodo Payments — cards and wallets, invoices,
          cancel any time.
        </p>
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

        <div className="relative mx-auto mt-12 flex max-w-6xl flex-wrap items-center justify-between gap-4 border-t border-[#E5E5E5] pt-6">
          <span className="text-[13px] text-[#71717A]">© 2026 Secura. Built for the vibe-coding era.</span>
          <Link href="/legal" className="text-[13px] text-[#71717A] underline underline-offset-2 transition-colors hover:text-[#0A0A0A]">
            All legal documents
          </Link>
        </div>
      </footer>
    </main>
  );
}
