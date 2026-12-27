import type { Metadata } from "next";
import Link from "next/link";
import JsonLd from "@/components/JsonLd";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";
import { yearlyPlanAvailable } from "@/lib/billing";
import { LEGAL_PROFILE } from "@/lib/legal/profile";
import {
  PRO_MONTHLY_USD,
  PRO_SCANS_PER_MONTH,
  PRO_YEARLY_SAVINGS_USD,
  PRO_YEARLY_USD,
  TRIAL_DAYS,
  TRIAL_SCANS_PER_DAY,
} from "@/lib/pricing";
import {
  CONTENT_MODIFIED,
  FOUNDER,
  breadcrumbNode,
  founderNode,
  graph,
  organizationNode,
  pageMetadata,
  webPageNode,
  websiteNode,
} from "@/lib/seo";

/**
 * /about — the entity and trust page.
 *
 * Everything on it is a fact that can be checked: the founder is the public
 * GitHub account that owns the repository, the service is open source under
 * AGPL-3.0, the operator jurisdiction is the one in the legal documents, and
 * the prices are read from lib/pricing. No invented biography, metrics or
 * reviews.
 */

const TITLE = "About Orpe — founder, mission and how it works";
const DESCRIPTION =
  "Orpe is a security review service for AI-built web apps, built by Abhishek Choudhary and open source under AGPL-3.0. What Orpe does, how it works and the principles behind it.";
const REPO_URL = "https://github.com/ABHISHEK-COLLABWE/scrut";

export const metadata: Metadata = pageMetadata({
  path: "/about",
  title: TITLE,
  description: DESCRIPTION,
});

const YEARLY_AVAILABLE = yearlyPlanAvailable();
const YEARLY_CLAUSE = YEARLY_AVAILABLE
  ? `, or $${PRO_YEARLY_USD} a year — $${PRO_YEARLY_SAVINGS_USD} less than paying monthly`
  : "";

const ABOUT_GRAPH = graph(
  organizationNode(),
  founderNode(),
  websiteNode(),
  webPageNode({
    path: "/about",
    name: TITLE,
    description: DESCRIPTION,
    type: "AboutPage",
    dateModified: CONTENT_MODIFIED,
  }),
  breadcrumbNode([
    { name: "Home", path: "/" },
    { name: "About", path: "/about" },
  ])
);

const PRINCIPLES = [
  {
    title: "Evidence over noise",
    body: "A finding earns its place in the report with a file and line, an exploit path, or agreement between independent reviewers. A single-source finding is labelled as one; an unverified lead stays unverified instead of borrowing the panel's endorsement.",
  },
  {
    title: "Honest about what AI can and cannot prove",
    body: "AI findings are probabilistic. Orpe is explicit that a clean scan is not proof an app is secure, and the AI Security Disclaimer is part of the report, not buried in a footer.",
  },
  {
    title: "Your code does not stick around",
    body: "The archive you upload is deleted as soon as the scan finishes, because the report does not need it. The report itself — findings, evidence and events — stays until you delete that scan or close your account.",
  },
  {
    title: "Open source, not a black box",
    body: "The entire scanning pipeline is public under the GNU AGPL-3.0. You can inspect what each check does, run it yourself, or use the hosted service at orpe.xyz.",
  },
];

const CTA =
  "inline-flex items-center justify-center gap-2 rounded-lg px-5 py-3 text-[14px] font-semibold transition-colors";

export default function AboutPage() {
  return (
    <main className="landing min-h-screen">
      <JsonLd data={ABOUT_GRAPH} />
      <SiteHeader />

      <section className="bg-white">
        <div className="mx-auto max-w-[1120px] px-6 pb-12 pt-16">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#8A8A83]">
            About
          </p>
          <h1 className="mt-4 max-w-[24ch] font-display text-[clamp(30px,4vw,44px)] font-semibold leading-[1.08] tracking-[-0.02em] text-[#0A0A0A]">
            Security review for the apps people build with AI.
          </h1>
          <p className="mt-5 max-w-[64ch] text-[16px] leading-relaxed text-[#4B5563]">
            Orpe is a security review service for web apps built with AI coding
            tools. Paste a project archive, check a single file, or point Orpe at
            a deployed URL, and it returns the leaked keys, missing
            authorization, injection bugs and risky dependencies an attacker
            would look for first — each with evidence and a fix.
          </p>
          <p className="mt-4 max-w-[64ch] text-[15px] leading-relaxed text-[#5A6070]">
            It is built and operated by {FOUNDER.name} as an independent
            project based in {LEGAL_PROFILE.jurisdiction}. The source is public
            on GitHub, and the hosted service at orpe.xyz is the paid product.
          </p>
        </div>
      </section>

      <section
        aria-labelledby="what-orpe-does"
        className="border-t border-[#EDF0F6] bg-white"
      >
        <div className="mx-auto max-w-[1120px] px-6 py-14">
          <h2
            id="what-orpe-does"
            className="font-display text-[clamp(24px,3vw,32px)] font-semibold leading-[1.12] tracking-[-0.02em] text-[#0A0A0A]"
          >
            What Orpe does
          </h2>
          <div className="mt-5 grid gap-8 md:grid-cols-2">
            <div className="space-y-4 text-[15px] leading-relaxed text-[#4B5563]">
              <p>
                Apps generated with tools like Lovable, Bolt, v0, Replit and
                Cursor ship quickly, and they repeat the same handful of
                mistakes: API keys committed to source or exposed to the
                browser, admin routes with no authorization check, database
                queries built from strings, and dependencies that were never
                audited. Orpe is built to catch those specific failures before
                an app is shared with real users.
              </p>
              <p>
                Every scan starts with deterministic checks: 13 secret checks,
                11 static-analysis rules, 12 malicious-code rules and npm
                advisories for each lockfile in the archive — 36 built-in checks
                plus dependency advisories. Then an AI red team proposes up to 15
                attack paths from the code, a blue team tries to refute weak
                ones, and a judge keeps only what the code supports. When you
                scan a live URL, the red team also probes the running app.
              </p>
            </div>
            <div className="space-y-4 text-[15px] leading-relaxed text-[#4B5563]">
              <p>
                The result is one prioritized report: a risk score backed by the
                severity mix, each finding with its file and line, the exploit
                path that proves it, a plain-English explanation and a concrete
                remediation. Every finding also carries a copyable fix prompt
                written for your project&apos;s stack, so the edit can start
                immediately.
              </p>
              <p>
                Alongside the security findings, a presence audit checks whether
                search engines and AI answer engines can read the app — robots
                directives, structured data and social link previews — and
                returns prioritized fixes for those too.
              </p>
            </div>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="founder"
        className="border-t border-[#EDF0F6] bg-[#FAFAF8]"
      >
        <div className="mx-auto max-w-[1120px] px-6 py-14">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#8A8A83]">
            Founder
          </p>
          <h2
            id="founder"
            className="mt-3 font-display text-[clamp(24px,3vw,32px)] font-semibold leading-[1.12] tracking-[-0.02em] text-[#0A0A0A]"
          >
            Who builds Orpe
          </h2>
          <div className="mt-5 max-w-[68ch] space-y-4 text-[15px] leading-relaxed text-[#4B5563]">
            <p>
              Orpe is designed, built and maintained by{" "}
              <strong className="font-semibold text-[#0A0A0A]">
                {FOUNDER.name}
              </strong>
              , its founder. That includes the deterministic scanners, the AI
              red-team / blue-team / judge pipeline, the report interface and
              the hosted service. His public work and the Orpe repository live
              on GitHub at{" "}
              <a
                href={FOUNDER.github}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-[#0A0A0A] underline underline-offset-2"
              >
                ABHISHEK-COLLABWE
              </a>
              .
            </p>
            <p>
              Orpe is open source under the GNU AGPL-3.0 license. You can read
              the code, audit the checks, or{" "}
              <a
                href={REPO_URL}
                target="_blank"
                rel="noreferrer"
                className="font-medium text-[#0A0A0A] underline underline-offset-2"
              >
                run the pipeline yourself
              </a>
              ; the hosted service adds the scanning infrastructure and the AI
              panel for a flat monthly price.
            </p>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="principles"
        className="border-t border-[#EDF0F6] bg-white"
      >
        <div className="mx-auto max-w-[1120px] px-6 py-14">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#8A8A83]">
            Principles
          </p>
          <h2
            id="principles"
            className="mt-3 font-display text-[clamp(24px,3vw,32px)] font-semibold leading-[1.12] tracking-[-0.02em] text-[#0A0A0A]"
          >
            How Orpe works, and what it refuses to claim.
          </h2>
          <div className="mt-8 grid gap-5 md:grid-cols-2">
            {PRINCIPLES.map((item) => (
              <div
                key={item.title}
                className="rounded-xl border border-[#E7E7E3] bg-white p-6"
              >
                <h3 className="font-display text-[17px] font-semibold tracking-[-0.01em] text-[#0A0A0A]">
                  {item.title}
                </h3>
                <p className="mt-2.5 text-[14.5px] leading-relaxed text-[#5A6070]">
                  {item.body}
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section
        aria-labelledby="pricing-contact"
        className="border-t border-[#EDF0F6] bg-[#FAFAF8]"
      >
        <div className="mx-auto grid max-w-[1120px] gap-5 px-6 py-14 md:grid-cols-2">
          <div className="rounded-xl border border-[#E7E7E3] bg-white p-6">
            <h2
              id="pricing-contact"
              className="font-display text-[20px] font-semibold tracking-[-0.015em] text-[#0A0A0A]"
            >
              What it costs
            </h2>
            <p className="mt-3 text-[14.5px] leading-relaxed text-[#4B5563]">
              Signing in starts a {TRIAL_DAYS}-day free trial with{" "}
              {TRIAL_SCANS_PER_DAY} scans a day — repo archive, single file or
              live URL — with all AI models included. After the trial, Pro is $
              {PRO_MONTHLY_USD}{" "}
              a month for {PRO_SCANS_PER_MONTH} scans
              {YEARLY_CLAUSE}, billed through Dodo Payments and cancellable any
              time. There is no free scan tier beyond the trial; the live demo
              report at{" "}
              <Link
                href="/scan/demo"
                className="font-medium text-[#0A0A0A] underline underline-offset-2"
              >
                /scan/demo
              </Link>{" "}
              is free and needs no account.
            </p>
          </div>
          <div className="rounded-xl border border-[#E7E7E3] bg-white p-6">
            <h2 className="font-display text-[20px] font-semibold tracking-[-0.015em] text-[#0A0A0A]">
              Contact and operator details
            </h2>
            <p className="mt-3 text-[14.5px] leading-relaxed text-[#4B5563]">
              Orpe is the trading name for the service; the operator is based
              in {LEGAL_PROFILE.jurisdiction} and governed by{" "}
              {LEGAL_PROFILE.governingLaw}. For support, privacy, security
              reports or legal questions, write to{" "}
              <a
                href={`mailto:${LEGAL_PROFILE.supportEmail}`}
                className="font-medium text-[#0A0A0A] underline underline-offset-2"
              >
                {LEGAL_PROFILE.supportEmail}
              </a>
              ,{" "}
              <a
                href={`mailto:${LEGAL_PROFILE.privacyEmail}`}
                className="font-medium text-[#0A0A0A] underline underline-offset-2"
              >
                {LEGAL_PROFILE.privacyEmail}
              </a>
              ,{" "}
              <a
                href={`mailto:${LEGAL_PROFILE.securityEmail}`}
                className="font-medium text-[#0A0A0A] underline underline-offset-2"
              >
                {LEGAL_PROFILE.securityEmail}
              </a>{" "}
              or{" "}
              <a
                href={`mailto:${LEGAL_PROFILE.legalEmail}`}
                className="font-medium text-[#0A0A0A] underline underline-offset-2"
              >
                {LEGAL_PROFILE.legalEmail}
              </a>
              . The full set of policies is in the{" "}
              <Link
                href="/legal"
                className="font-medium text-[#0A0A0A] underline underline-offset-2"
              >
                legal index
              </Link>
              .
            </p>
          </div>
        </div>
      </section>

      <section className="border-t border-[#EDF0F6] bg-white">
        <div className="mx-auto max-w-[1120px] px-6 py-12">
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/product"
              className={`${CTA} bg-[var(--hero-blue)] text-white hover:bg-[var(--hero-blue-hi)]`}
            >
              How Orpe works
            </Link>
            <Link
              href="/scan/demo"
              className={`${CTA} border border-[#D5DAE5] bg-white text-[#0A0A0A] hover:border-[#B9C2D4] hover:bg-[#F6F8FC]`}
            >
              See a live report
            </Link>
            <Link
              href="/sign-up"
              className={`${CTA} border border-[#D5DAE5] bg-white text-[#0A0A0A] hover:border-[#B9C2D4] hover:bg-[#F6F8FC]`}
            >
              Start your {TRIAL_DAYS}-day free trial
            </Link>
          </div>
        </div>
      </section>

      <SiteFooter />
    </main>
  );
}
