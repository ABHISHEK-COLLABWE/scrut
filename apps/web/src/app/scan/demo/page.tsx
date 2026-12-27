import type { Metadata } from "next";
import Link from "next/link";
import JsonLd from "@/components/JsonLd";
import DemoScan from "./DemoScan";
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

const TITLE = "Live scan report — Orpe";
const DESCRIPTION =
  "See exactly what Orpe returns: every finding, the evidence behind it, and a fix prompt you can paste into your codebase.";

export const metadata: Metadata = pageMetadata({
  path: "/scan/demo",
  title: TITLE,
  description: DESCRIPTION,
});

const YEARLY_CLAUSE = yearlyPlanAvailable()
  ? `, or $${PRO_YEARLY_USD} a year — $${PRO_YEARLY_SAVINGS_USD} less than paying monthly`
  : "";

/**
 * Questions answer engines and visitors ask about the sample report. Shared
 * between the visible FAQ and the FAQPage node so the two can never diverge.
 */
const DEMO_FAQ = [
  {
    q: "Is this demo report from a real scan?",
    a: "Yes. It replays a scan of a deliberately vulnerable Express sample app called my-lovable-app through the same report component a live scan uses. The transcript, risk score, findings and evidence are a fixed sample: opening this page never runs code from the sample app, and the eval() payload it flags is reported, not executed.",
  },
  {
    q: "What does the 87/100 risk score mean?",
    a: "It is the report's single triage number, backed by the severity mix: seven findings in total — two critical, three high (one flagged suspicious rather than confirmed) and two medium. Six are confirmed exploitable; the seventh, an encoded payload passed to eval(), is flagged for review because Orpe never executes suspicious code.",
  },
  {
    q: "How do I scan my own app?",
    a: `Sign in and every account starts with a ${TRIAL_DAYS}-day free trial: ${TRIAL_SCANS_PER_DAY} scans a day of any kind — repo archive, single file or live URL — with all AI models included. After the trial, Pro is $${PRO_MONTHLY_USD} a month for ${PRO_SCANS_PER_MONTH} scans${YEARLY_CLAUSE}. The demo stays free and needs no account.`,
  },
  {
    q: "What happens to the code I upload?",
    a: "The uploaded archive is deleted as soon as the scan finishes; the report does not need it. The report itself — findings, evidence and events — stays until you delete that scan or your account. AI findings are probabilistic, so a clean scan is not proof that an app is secure.",
  },
];

const DEMO_GRAPH = graph(
  webPageNode({
    path: "/scan/demo",
    name: TITLE,
    description: DESCRIPTION,
    aboutApplication: true,
    dateModified: CONTENT_MODIFIED,
  }),
  breadcrumbNode([
    { name: "Home", path: "/" },
    { name: "Live demo", path: "/scan/demo" },
  ]),
  faqPageNode(DEMO_FAQ, "/scan/demo")
);

const FINDING_SUMMARY = [
  {
    severity: "Critical",
    text: "Missing authorization on an admin route — POST /api/admin/delete-user succeeds with no token, so anyone can delete users.",
  },
  {
    severity: "Critical",
    text: "Leaked secret — an AWS secret key is committed in plain text in config.js at line 5.",
  },
  {
    severity: "High",
    text: "Information disclosure — errors return full stack traces with file names and line numbers.",
  },
  {
    severity: "High",
    text: "Resource abuse — nothing throttles repeat requests, so 100 requests per second saturate the server.",
  },
  {
    severity: "Medium",
    text: "SQL injection — a quote in the search parameter changes the query and returns all 847 user records.",
  },
  {
    severity: "Medium",
    text: "Stored cross-site scripting — HTML in a profile comment is rendered unescaped and executes for every reader.",
  },
  {
    severity: "Flagged suspicious",
    text: "Encoded payload passed to eval() in utils/stats.js — reported for review, never executed.",
  },
];

const REPORT_GUIDE = [
  {
    title: "Severity and risk score",
    body: "Every finding is rated critical, high or medium by real-world impact, and the risk score summarises the mix behind it — 87/100 in this report. The dangerous, exploitable issue is always at the top.",
  },
  {
    title: "Evidence, not guesses",
    body: "Each finding names the file and line, the exploit path that proves it, and how many reviewers or scanners corroborated it. Unverified leads stay unverified, and single-source findings say so instead of borrowing the panel's endorsement.",
  },
  {
    title: "What is wrong, why it matters, how to fix it",
    body: "Plain-English sections explain the issue, a concrete remediation shows the code change, and a copyable fix prompt is written for the project's stack so you can paste it straight into your editor.",
  },
  {
    title: "Presence audit",
    body: "Alongside code findings, the report checks whether search engines and AI answer engines can read the app. In this sample it catches a scaffold noindex tag and missing JSON-LD structured data — two issues that hide an otherwise working app.",
  },
];

export default function DemoPage() {
  return (
    <main className="min-h-[100dvh] bg-ink">
      <JsonLd data={DEMO_GRAPH} />
      {/* The replay draws the same reference shell a real scan does while it
          runs, and the report brings the app chrome back when it finishes. */}
      <h1 className="sr-only">
        Live Orpe scan report — findings, evidence and fixes
      </h1>
      <DemoScan />

      {/* Server-rendered explainer below the interactive replay. The replay is
          client-only, so without this section the HTML served to crawlers and
          answer engines held little more than a heading; everything below is
          part of the first response and mirrors the real demo fixture. */}
      <article
        aria-labelledby="demo-report-guide"
        className="border-t border-line bg-panel-2 px-5 py-14 sm:px-8 sm:py-16"
      >
        <div className="mx-auto max-w-[820px]">
          <p className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-mist">
            About this report
          </p>
          <h2
            id="demo-report-guide"
            className="mt-3 font-display text-[clamp(26px,3.4vw,36px)] font-semibold leading-[1.1] tracking-[-0.02em] text-fog"
          >
            What this demo report shows
          </h2>
          <p className="mt-4 text-[15px] leading-relaxed text-mist">
            This page replays a complete Orpe report for my-lovable-app, a
            deliberately vulnerable Express sample app. The scan combined
            deterministic scanners, an AI red team, a blue team and a judge.
            You can watch the transcript, the discovery map and the findings
            build themselves exactly as they do for a real upload — the
            finished report has a risk score of 87/100.
          </p>

          <ul className="mt-6 space-y-3">
            {FINDING_SUMMARY.map((item) => (
              <li
                key={item.text}
                className="flex flex-col gap-1 rounded-lg border border-line bg-panel p-4 sm:flex-row sm:gap-4"
              >
                <span className="shrink-0 font-mono text-[10.5px] uppercase tracking-[0.14em] text-fog sm:w-[132px] sm:pt-0.5">
                  {item.severity}
                </span>
                <span className="text-[14px] leading-relaxed text-mist">
                  {item.text}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-4 text-[14px] leading-relaxed text-mist">
            The dependency audit also flags three packages with known
            advisories in the lockfile, and the presence audit returns four
            SEO, AI-answer-visibility and link-preview recommendations — two of
            them high impact.
          </p>

          <h2 className="mt-12 font-display text-[clamp(24px,3vw,32px)] font-semibold leading-[1.12] tracking-[-0.02em] text-fog">
            How to read an Orpe report
          </h2>
          <p className="mt-4 text-[15px] leading-relaxed text-mist">
            A report is meant to be acted on in order, not read top to bottom
            like a log file. These are the four parts that decide what you fix
            first:
          </p>
          <dl className="mt-6 grid gap-3 sm:grid-cols-2">
            {REPORT_GUIDE.map((item) => (
              <div
                key={item.title}
                className="rounded-lg border border-line bg-panel p-5"
              >
                <dt className="font-display text-[15px] font-semibold text-fog">
                  {item.title}
                </dt>
                <dd className="mt-1.5 text-[13.5px] leading-relaxed text-mist">
                  {item.body}
                </dd>
              </div>
            ))}
          </dl>
          <p className="mt-5 text-[14px] leading-relaxed text-mist">
            A report is evidence, not a guarantee: AI findings are
            probabilistic, and a clean scan does not prove that an app is
            secure. Orpe says so on every report and in its{" "}
            <Link
              href="/legal/ai-security-disclaimer"
              className="font-medium text-fog underline underline-offset-2"
            >
              AI Security Disclaimer
            </Link>
            .
          </p>

          <h2 className="mt-12 font-display text-[clamp(24px,3vw,32px)] font-semibold leading-[1.12] tracking-[-0.02em] text-fog">
            Demo report FAQ
          </h2>
          <div className="mt-5 space-y-4">
            {DEMO_FAQ.map((item) => (
              <section
                key={item.q}
                className="rounded-lg border border-line bg-panel p-5"
              >
                <h3 className="font-display text-[15.5px] font-semibold text-fog">
                  {item.q}
                </h3>
                <p className="mt-2 text-[14px] leading-relaxed text-mist">
                  {item.a}
                </p>
              </section>
            ))}
          </div>

          <div className="mt-10 flex flex-wrap items-center gap-3">
            <Link href="/product" className="btn btn-primary">
              How Orpe works
            </Link>
            <Link href="/sign-up" className="btn btn-ghost">
              Start your {TRIAL_DAYS}-day free trial
            </Link>
          </div>
        </div>
      </article>
    </main>
  );
}
