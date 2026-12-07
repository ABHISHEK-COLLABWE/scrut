import Link from "next/link";
import Icon from "@/components/Icon";
import type { IconName } from "@/components/Icon";
import LazyVideo from "@/components/landing/LazyVideo";
import Reveal from "@/components/landing/Reveal";
import Faq from "@/components/landing/Faq";
import ProPlanCard from "@/components/landing/ProPlanCard";
import SiteFooter from "@/components/SiteFooter";
import { yearlyPlanAvailable } from "@/lib/billing";
import { PRO_MONTHLY_USD, PRO_SCANS_PER_MONTH } from "@/lib/pricing";

const STACK = [
  { name: "Clerk", role: "auth + sessions", logo: "/logos/clerk.svg" },
  { name: "Convex", role: "database + storage", logo: "/logos/convex.svg" },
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

const PRO_FEATURES = [
  `${PRO_SCANS_PER_MONTH} repo scans a month`,
  "Live URL scans of a deployed app",
  "Secrets, SAST and dependency scanners",
  "AI red team, blue team and judge",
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
      <h2 className="mt-3 font-display text-[clamp(30px,3.8vw,44px)] font-medium leading-[1.06] tracking-[-0.035em] text-[#0A0A0A]">
        {title}
      </h2>
      {sub && (
        <p className="mt-4 text-[16px] leading-relaxed text-[#6B7280]">{sub}</p>
      )}
    </Reveal>
  );
}

export default function LandingBody() {
  // Build-time: with no annual Dodo product there is nothing to sell, so the
  // card shows one price instead of a toggle that cannot check out.
  const yearlyAvailable = yearlyPlanAvailable();

  return (
    <>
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
              Secured by Clerk, Convex, Arcjet and Vercel.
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
      {/* The console — the reference's claim/lede row, then the        */}
      {/* product: the browser-chrome plate at full column width.       */}
      {/* ---------------------------------------------------------- */}
      <section className="pt-24 pl-[var(--gutter-start)] pr-6">
        {/* Left-aligned on the hero's own gutter rather than centred in the
            1152px column: the headline is the second half of one sentence
            with the hero claim, so it has to start on the same edge. */}
        <div className="max-w-6xl">
          <Reveal>
            {/* Broken into two lines on purpose: at desktop the sentence fits
                on one and reads as a banner instead of a headline. */}
            <h2 className="font-display text-[clamp(32px,4.6vw,60px)] font-medium leading-[1.06] tracking-[-0.035em] text-[#0A0A0A]">
              The whole security review,
              <br />
              in one console.
            </h2>

            {/* Flat and full-width on purpose: the dashboard is the proof, and
                the tilted stage scaled the findings list down until the rows
                were unreadable. The plate now takes the whole column. */}
            <div className="mt-12 overflow-hidden rounded-xl border border-[#E0E0E0] bg-white shadow-[0_34px_70px_-34px_rgba(10,10,10,0.28),0_8px_20px_-14px_rgba(10,10,10,0.12)]">
              <div className="flex items-center gap-2.5 border-b border-[#EDEDED] bg-[#FAFAFA] px-3 py-2 sm:gap-3 sm:px-4 sm:py-3">
                <span className="flex gap-1.5" aria-hidden="true">
                  <i className="h-2 w-2 rounded-full bg-[#E0E0E0] sm:h-2.5 sm:w-2.5" />
                  <i className="h-2 w-2 rounded-full bg-[#E0E0E0] sm:h-2.5 sm:w-2.5" />
                  <i className="h-2 w-2 rounded-full bg-[#E0E0E0] sm:h-2.5 sm:w-2.5" />
                </span>
                <span className="min-w-0 flex-1 truncate rounded-md border border-[#EAEAEA] bg-white px-2.5 py-[3px] font-mono text-[10px] text-[#9A9AA2] sm:flex-none sm:px-3 sm:py-1 sm:text-[11px]">
                  app.scrut.app/dashboard
                </span>
              </div>

              {/* The full capture at its native 16:10, not cropped and not
                  faded: every finding row stays visible at every width. */}
              <div className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/dashboard-live-1600.webp?v=light9"
                  srcSet="/dashboard-live-1600.webp?v=light9 1600w, /dashboard-live.webp?v=light9 2560w"
                  sizes="(max-width: 768px) 92vw, 1152px"
                  alt="The Scrut dashboard: recent scans, their findings and the report for each one"
                  className="block h-auto w-full"
                  loading="lazy"
                  decoding="async"
                  fetchPriority="low"
                />
              </div>
            </div>
          </Reveal>
        </div>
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
            <h2 className="mt-3 max-w-[20ch] font-display text-[clamp(30px,3.6vw,42px)] font-medium leading-[1.06] tracking-[-0.035em] text-[#0A0A0A]">
              Everything the agents did, on one page.
            </h2>
            <p className="mt-4 max-w-[58ch] text-[16px] leading-relaxed text-[#6B7280]">
              Not a list of warnings — a verdict. Risk score, severity mix, the
              full transcript, and a fix prompt waiting next to every finding.
            </p>
          </Reveal>

          {/* The gap is wider than a hairline on purpose: the monitor is the
              anchor tile, and at 16px its bezel and stand read as touching the
              four small tiles beside it. */}
          <div className="mt-9 grid gap-5 sm:grid-cols-2 lg:grid-cols-4 lg:gap-8">
            <Reveal className="sm:col-span-2 lg:col-span-2 lg:row-span-2">
              <div className="flex h-full items-start">
                {/* The full 22 s sweep, dropped to 30 fps and cropped to the
                    panel's 2.34:1 so it fills the glass with no bands. */}
                <figure className="lf-monitor w-full">
                  {/* The clip sits behind the cutout, so the bezel shapes it —
                      no rectangle, no frame of our own. */}
                  <div className="lf-monitor-screen">
                    <LazyVideo
                      src="/scan-demo.mp4?v=4"
                      type="video/mp4"
                      poster="/scan-demo-poster.jpg?v=4"
                      ariaLabel="A Scrut scan, from the zip drop to the finished report"
                    />
                  </div>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    className="lf-monitor-frame"
                    src="/monitor-flat.webp?v=1"
                    alt=""
                    aria-hidden="true"
                    loading="lazy"
                    decoding="async"
                    fetchPriority="low"
                  />
                </figure>
              </div>
            </Reveal>

            {REPORT_POINTS.map((point, index) => (
              <Reveal
                key={point.title}
                delay={60 + index * 70}
                className="h-full"
              >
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
            <h2 className="mt-3 font-display text-[clamp(30px,3.8vw,44px)] font-medium leading-[1.06] tracking-[-0.035em] text-[#0A0A0A]">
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
      {/* Pricing — Clerk signs you in; Dodo takes the money. The      */}
      {/* subscription comes back as a webhook, never as a client flag. */}
      {/* ---------------------------------------------------------- */}
      <section id="pricing" className="scroll-mt-24 px-6 pt-28">
        <SectionHead
          kicker="Pricing"
          title="See a real scan free. Pay only to scan your code."
          sub={`The live demo is open to everyone. Scanning your own project is Pro: $${PRO_MONTHLY_USD} a month for ${PRO_SCANS_PER_MONTH} scans — cancel any time.`}
        />
        <div className="mx-auto mt-12 max-w-xl">
          <Reveal>
            <div className="relative h-full rounded-2xl border border-[#0A0A0A] bg-white shadow-[0_24px_60px_-40px_rgba(10,10,10,0.45)]">
              <ProPlanCard
                yearlyAvailable={yearlyAvailable}
                features={PRO_FEATURES}
              />
            </div>
          </Reveal>
          <p className="mt-5 text-center text-[13px] text-[#71717A]">
            Want to see a scan first?{" "}
            <Link
              href="/scan/demo"
              prefetch={false}
              className="font-medium text-[#0A0A0A] underline underline-offset-4"
            >
              Open the live demo
            </Link>
            .
          </p>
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
          <h2 className="mx-auto max-w-3xl font-display text-[clamp(34px,4.6vw,54px)] font-medium leading-[1.06] tracking-[-0.035em] text-[#0A0A0A]">
            Find what your vibe-coded app leaks.
          </h2>
          <Link href="/#pricing" prefetch={false} className="lf-btn lf-btn-dark mt-8">
            Get Pro — run your first scan
            <Icon name="arrow-right" size={16} />
          </Link>
        </Reveal>
      </section>

      {/* ---------------------------------------------------------- */}
      {/* Footer — shared with the app pages, so one lockup, one set   */}
      {/* of columns and every legal document listed by name.          */}
      {/* ---------------------------------------------------------- */}
      <SiteFooter />
    </>
  );
}
