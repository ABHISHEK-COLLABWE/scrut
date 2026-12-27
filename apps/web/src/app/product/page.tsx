import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import JsonLd from "@/components/JsonLd";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";
import { yearlyPlanAvailable } from "@/lib/billing";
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
  breadcrumbNode,
  faqPageNode,
  graph,
  pageMetadata,
  webPageNode,
} from "@/lib/seo";
import { advertisedUploadMb } from "@/lib/upload-limit";

/**
 * /product — what the scanner actually does, in the order a visitor uses it
 * (drop a project in, get probed, ship a fix), then the real dashboard as
 * proof. Facts only: every claim here maps to a real capability — zips up to
 * the enforced upload cap with node_modules skipped, the deterministic
 * scanners plus the AI red team, and the prioritized report with a fix per
 * finding. The visible HowTo steps and the FAQ are the same strings as their
 * structured-data nodes, so the page can never promise more than the schema.
 */

const TITLE = "Security scanning for AI-built apps — Orpe";
/**
 * The cap routes enforce is the cap copy quotes: both places read the one
 * value in lib/upload-limit, so the two can never drift again. (The 150 MB
 * literal that used to live here had drifted below the actual 500 MB knob.)
 */
const UPLOAD_CAP = advertisedUploadMb();
const YEARLY_AVAILABLE = yearlyPlanAvailable();
const DESCRIPTION = `Upload a project up to ${UPLOAD_CAP} MB or scan a live URL. Orpe runs secret, static-analysis and dependency scanners plus an AI red team, and returns a ranked report with a fix for every finding.`;

export const metadata: Metadata = pageMetadata({
  path: "/product",
  title: TITLE,
  description: DESCRIPTION,
});

const STEPS = [
  {
    n: "01",
    title: "Drop your project in",
    body: `Bring the zip of the app you just built — projects up to ${UPLOAD_CAP} MB, and node_modules, build output and binary assets are skipped automatically.`,
  },
  {
    n: "02",
    title: "Scan like an attacker",
    body: "Deterministic scanners and an AI red team probe what the code generator left open: leaked secrets, injected commands, script injection, path traversal, unsafe code, resource abuse.",
  },
  {
    n: "03",
    title: "Ship with a fix in hand",
    body: "Every finding arrives with the evidence that proves it and a concrete fix — ranked by real risk, so the dangerous thing gets fixed first.",
  },
];

const CHECKS = [
  {
    title: "Deterministic scanners",
    body: "13 secret checks (11 credential patterns plus committed .env and secret-file detection), 11 static-analysis rules for injection, XSS and unsafe filesystem or process use, 12 malicious-code rules, and npm advisories for every lockfile in the archive — 36 fixed checks plus dependency advisories. Optional gitleaks, Semgrep and Nuclei packs add their own rule sets when enabled.",
  },
  {
    title: "AI red team, blue team and judge",
    body: "The red team proposes up to 15 attack paths from your code — and probes the live URL when you give it one. A blue team tries to refute weak findings, and a judge keeps only the paths the code actually supports. Multi-model agreement is recorded as corroboration; an unverified lead stays unverified.",
  },
  {
    title: "Plain-English evidence and fixes",
    body: "Each finding explains what is wrong, why it matters and how to fix it, with the file and line, the exploit path that proves it, a concrete remediation and a copyable fix prompt written for your project's stack.",
  },
  {
    title: "Presence audit",
    body: "The report also checks whether search engines and AI answer engines can read your app — robots directives, structured data, social link previews — and returns prioritized SEO, AEO and brand fixes alongside the security findings.",
  },
];

const REPORT_INCLUDES = [
  "One risk score, backed by the severity mix — critical, high and medium findings ranked by real risk.",
  "The full transcript of what ran, what it found and what was refuted, plus a discovery map drawn as the scan progresses.",
  "A copyable fix prompt next to every finding, and a concrete remediation you can apply immediately.",
  "The stored report — findings, evidence and events — until you delete the scan or close your account.",
];

const YEARLY_CLAUSE = YEARLY_AVAILABLE
  ? `, or $${PRO_YEARLY_USD} a year ($${PRO_YEARLY_SAVINGS_USD} less than paying monthly)`
  : "";

const PRODUCT_FAQ = [
  {
    q: "What can I scan with Orpe?",
    a: `Upload a project zip up to ${UPLOAD_CAP} MB, check a single file, or point Orpe at a deployed URL you own. node_modules, build output and binary assets are skipped automatically, and live URL scans share the same allowance as archives and single files.`,
  },
  {
    q: "What does an Orpe scan check?",
    a: "Every scan runs 36 built-in checks — 13 secret checks, 11 static-analysis rules and 12 malicious-code rules — plus dependency advisories from npm audit, then an AI red team, blue team and judge that turn the results into exploit-backed findings. Optional gitleaks, Semgrep and Nuclei packs add their own rules when enabled. The report also includes a presence audit for search and AI-answer visibility.",
  },
  {
    q: "What do I get back from a scan?",
    a: "A prioritized report with one risk score, each finding's severity, file and line, exploit path, plain-English explanation and concrete fix, plus a copyable fix prompt for your stack. You also get the full scan transcript and the stored report until you delete it.",
  },
  {
    q: "How much does Pro cost?",
    a: `Signing in starts a ${TRIAL_DAYS}-day free trial: ${TRIAL_SCANS_PER_DAY} scans a day — repo archive, single file or live URL — with all AI models included. After the trial the app locks until you buy Pro: $${PRO_MONTHLY_USD} a month for ${PRO_SCANS_PER_MONTH} scans${YEARLY_CLAUSE}. Billing runs through Dodo Payments and you can cancel any time from the dashboard.`,
  },
  {
    q: "What happens to the code I upload?",
    a: "The uploaded archive is deleted as soon as the scan finishes — the report does not need it. The report itself (findings, evidence and events) stays until you delete that scan or close your account. Uploaded code is processed by the named vendors in the Third-Party AI Processing Disclosure, and AI findings are probabilistic: a clean scan is not proof that an app is secure.",
  },
];

const PRODUCT_GRAPH = graph(
  webPageNode({
    path: "/product",
    name: TITLE,
    description: DESCRIPTION,
    aboutApplication: true,
    dateModified: CONTENT_MODIFIED,
  }),
  breadcrumbNode([
    { name: "Home", path: "/" },
    { name: "Product", path: "/product" },
  ]),
  {
    "@type": "HowTo",
    name: "Scan an AI-built app with Orpe",
    description:
      "Upload the project, let the deterministic scanners and AI red team probe it, then fix what the report ranks highest.",
    step: STEPS.map((step, index) => ({
      "@type": "HowToStep",
      position: index + 1,
      name: step.title,
      text: step.body,
    })),
  },
  faqPageNode(PRODUCT_FAQ, "/product")
);

const CTA =
  "inline-flex items-center justify-center gap-2 rounded-lg px-5 py-3 text-[14px] font-semibold transition-colors";

export default function ProductPage() {
  return (
    <main className="landing min-h-screen">
      <JsonLd data={PRODUCT_GRAPH} />
      <SiteHeader />

      <section className="bg-white">
        <div className="mx-auto max-w-[1120px] px-6 pb-12 pt-16">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#8A8A83]">
            Product
          </p>
          <h1 className="mt-4 max-w-[24ch] font-display text-[clamp(30px,4vw,44px)] font-semibold leading-[1.08] tracking-[-0.02em] text-[#0A0A0A]">
            Security review for the app you just built.
          </h1>
          <p className="mt-5 max-w-[62ch] text-[16px] leading-relaxed text-[#4B5563]">
            Upload your AI-built project. Deterministic scanners and an AI red
            team find what the code generator left open — with evidence and a
            fix for every finding.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/#pricing"
              prefetch={false}
              className={`${CTA} bg-[var(--hero-blue)] text-white hover:bg-[var(--hero-blue-hi)]`}
            >
              Get Pro — scan your project
            </Link>
            <Link
              href="/scan/demo"
              className={`${CTA} border border-[#D5DAE5] bg-white text-[#0A0A0A] hover:border-[#B9C2D4] hover:bg-[#F6F8FC]`}
            >
              See a live report
            </Link>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="how-it-works"
        className="border-t border-[#EDF0F6] bg-white"
      >
        <div className="mx-auto max-w-[1120px] px-6 pb-4 pt-12">
          <h2
            id="how-it-works"
            className="font-display text-[24px] font-semibold tracking-[-0.015em] text-[#0A0A0A]"
          >
            How a scan works
          </h2>
        </div>
        <div className="mx-auto grid max-w-[1120px] gap-10 px-6 pb-16 pt-6 md:grid-cols-3">
          {STEPS.map((step) => (
            <div key={step.n}>
              <span className="font-mono text-[12px] tracking-[0.2em] text-[#9AA1B0]">
                {step.n}
              </span>
              <h3 className="mt-3 font-display text-[19px] font-semibold tracking-[-0.01em] text-[#0A0A0A]">
                {step.title}
              </h3>
              <p className="mt-2.5 text-[14.5px] leading-relaxed text-[#5A6070]">
                {step.body}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section
        aria-labelledby="what-we-check"
        className="border-t border-[#EDF0F6] bg-[#FAFAF8]"
      >
        <div className="mx-auto max-w-[1120px] px-6 py-16">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#8A8A83]">
            Coverage
          </p>
          <h2
            id="what-we-check"
            className="mt-3 max-w-[24ch] font-display text-[clamp(26px,3.2vw,36px)] font-semibold leading-[1.1] tracking-[-0.02em] text-[#0A0A0A]"
          >
            What every scan checks.
          </h2>
          <p className="mt-4 max-w-[68ch] text-[15.5px] leading-relaxed text-[#4B5563]">
            Orpe is built for web apps generated with AI coding tools, where the
            common failures are predictable: secrets committed to source, admin
            routes without authorization, raw SQL built from strings, and
            dependencies left unpinned. A scan looks for those in three passes —
            deterministic scanners, an adversarial AI review, and a prioritized
            report.
          </p>
          <div className="mt-10 grid gap-5 md:grid-cols-2">
            {CHECKS.map((item) => (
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
          <p className="mt-6 max-w-[68ch] text-[14px] leading-relaxed text-[#5A6070]">
            Upload vs live URL: an archive scan reviews the code you built and
            checks the dependency tree in its lockfile; a live URL scan adds the
            running app to the review. Single-file checks cover one snippet or
            config file when you want a quick answer. All three draw from the
            same monthly or trial allowance.
          </p>
        </div>
      </section>

      <section
        aria-labelledby="the-report"
        className="border-t border-[#EDF0F6] bg-white"
      >
        <div className="mx-auto max-w-[1160px] px-6 py-16">
          <div className="max-w-[1120px]">
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#8A8A83]">
              The report
            </p>
            <h2
              id="the-report"
              className="mt-3 max-w-[24ch] font-display text-[clamp(26px,3.2vw,36px)] font-semibold leading-[1.1] tracking-[-0.02em] text-[#0A0A0A]"
            >
              One report, ranked by real risk.
            </h2>
            <p className="mt-4 max-w-[68ch] text-[15.5px] leading-relaxed text-[#4B5563]">
              Open it once and you know what to fix first. This is the actual
              dashboard and report surface a scan produces — not a mock-up.
            </p>
          </div>

          <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
            <figure className="overflow-hidden rounded-xl border border-[#E7E7E3] bg-white shadow-[0_18px_50px_-18px_rgba(24,36,60,0.28)]">
              <div
                className="flex items-center gap-1.5 border-b border-[#E7E7E3] bg-[#FAFAF8] px-3 py-2"
                aria-hidden="true"
              >
                <span className="h-2.5 w-2.5 rounded-full bg-[#E5E5E0]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#E5E5E0]" />
                <span className="h-2.5 w-2.5 rounded-full bg-[#E5E5E0]" />
                <span className="ml-3 rounded-full bg-white px-2.5 py-0.5 font-mono text-[10px] text-[#8A8A83]">
                  orpe · dashboard
                </span>
              </div>
              {/* Bump ?v= whenever public/dashboard-live.png is re-captured —
                  the dev image optimizer caches by URL and would
                  otherwise serve a stale capture. Last: light10. */}
              <Image
                src="/dashboard-live.png?v=light10"
                alt="The Orpe dashboard — a drop-your-project starter, four metric cards, the Threat Anomalies wave, and the findings table"
                width={1280}
                height={1333}
                className="h-auto w-full"
              />
            </figure>
            <ul className="space-y-3">
              {REPORT_INCLUDES.map((line) => (
                <li
                  key={line}
                  className="rounded-lg border border-[#EDF0F6] bg-[#FAFAF8] p-4 text-[14px] leading-relaxed text-[#4B5563]"
                >
                  {line}
                </li>
              ))}
            </ul>
          </div>
          <div className="mt-10 flex flex-wrap items-center gap-3">
            <Link
              href="/scan/demo"
              prefetch={false}
              className={`${CTA} bg-[var(--hero-blue)] text-white hover:bg-[var(--hero-blue-hi)]`}
            >
              Open the live demo report
            </Link>
            <Link
              href="/#pricing"
              prefetch={false}
              className={`${CTA} border border-[#D5DAE5] bg-white text-[#0A0A0A] hover:border-[#B9C2D4] hover:bg-[#F6F8FC]`}
            >
              Get Pro
            </Link>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="pricing-privacy"
        className="border-t border-[#EDF0F6] bg-[#FAFAF8]"
      >
        <div className="mx-auto grid max-w-[1120px] gap-5 px-6 py-16 md:grid-cols-2">
          <div className="rounded-xl border border-[#E7E7E3] bg-white p-6">
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#8A8A83]">
              Pricing
            </p>
            <h2
              id="pricing-privacy"
              className="mt-3 font-display text-[22px] font-semibold tracking-[-0.015em] text-[#0A0A0A]"
            >
              Try it free for {TRIAL_DAYS} days.
            </h2>
            <p className="mt-3 text-[14.5px] leading-relaxed text-[#4B5563]">
              Sign in and use the app free for {TRIAL_DAYS} days:{" "}
              {TRIAL_SCANS_PER_DAY} scans a day — repo, file or live URL — with
              all AI models included. After the trial the app locks until you
              purchase Pro: ${PRO_MONTHLY_USD} a month for{" "}
              {PRO_SCANS_PER_MONTH} scans
              {YEARLY_AVAILABLE
                ? `, or $${PRO_YEARLY_USD} a year (saves $${PRO_YEARLY_SAVINGS_USD})`
                : ""}
              . Payments, invoices and tax run through Dodo Payments, and you
              can cancel any time from the dashboard.{" "}
              <Link
                href="/#pricing"
                prefetch={false}
                className="font-medium text-[#0A0A0A] underline underline-offset-2"
              >
                See plans
              </Link>
            </p>
          </div>
          <div className="rounded-xl border border-[#E7E7E3] bg-white p-6">
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#8A8A83]">
              Privacy
            </p>
            <h2 className="mt-3 font-display text-[22px] font-semibold tracking-[-0.015em] text-[#0A0A0A]">
              Your archive does not stick around.
            </h2>
            <p className="mt-3 text-[14.5px] leading-relaxed text-[#4B5563]">
              The uploaded archive is deleted as soon as the scan finishes. The
              report — findings, evidence and events — stays until you delete
              it. AI findings are probabilistic, so a clean scan is not proof
              that an app is secure. Read the{" "}
              <Link
                href="/legal/source-code-upload-policy"
                className="font-medium text-[#0A0A0A] underline underline-offset-2"
              >
                upload data policy
              </Link>
              ,{" "}
              <Link
                href="/legal/ai-processing"
                className="font-medium text-[#0A0A0A] underline underline-offset-2"
              >
                AI processing disclosure
              </Link>{" "}
              and{" "}
              <Link
                href="/legal/ai-security-disclaimer"
                className="font-medium text-[#0A0A0A] underline underline-offset-2"
              >
                AI Security Disclaimer
              </Link>
              .
            </p>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="product-faq"
        className="border-t border-[#EDF0F6] bg-white"
      >
        <div className="mx-auto max-w-[820px] px-6 py-16">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#8A8A83]">
            FAQ
          </p>
          <h2
            id="product-faq"
            className="mt-3 font-display text-[clamp(26px,3.2vw,34px)] font-semibold leading-[1.1] tracking-[-0.02em] text-[#0A0A0A]"
          >
            Product questions, answered.
          </h2>
          <div className="mt-8 space-y-3">
            {PRODUCT_FAQ.map((item) => (
              <section
                key={item.q}
                className="rounded-xl border border-[#E7E7E3] bg-white p-5"
              >
                <h3 className="font-display text-[16px] font-semibold text-[#0A0A0A]">
                  {item.q}
                </h3>
                <p className="mt-2 text-[14.5px] leading-relaxed text-[#5A6070]">
                  {item.a}
                </p>
              </section>
            ))}
          </div>
          <div className="mt-10 flex flex-wrap items-center gap-3">
            <Link
              href="/#pricing"
              prefetch={false}
              className={`${CTA} bg-[var(--hero-blue)] text-white hover:bg-[var(--hero-blue-hi)]`}
            >
              Get Pro — scan your project
            </Link>
            <Link
              href="/scan/demo"
              className={`${CTA} border border-[#D5DAE5] bg-white text-[#0A0A0A] hover:border-[#B9C2D4] hover:bg-[#F6F8FC]`}
            >
              See a live report
            </Link>
          </div>
        </div>
      </section>

      <SiteFooter />
    </main>
  );
}
