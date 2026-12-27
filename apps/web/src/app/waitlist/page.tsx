import type { Metadata } from "next";
import Link from "next/link";
import { data } from "@orpe/db";
import BrandMark from "@/components/BrandMark";
import JsonLd from "@/components/JsonLd";
import WaitlistHero from "@/components/waitlist/WaitlistHero";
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

/**
 * Early access & product updates — one page, not a second landing page. The
 * page is a composition around the email form and pass, with the honest
 * product facts and FAQ rendered on the server underneath so crawlers and
 * visitors read the same offer.
 *
 * The pass shows the honest next number in line: a real `WaitlistEntry` count,
 * never a made-up waitlist size.
 *
 * The old beta-and-locked-price promise is deliberately gone: Pro is on sale
 * now through the normal trial and subscription, and this list only promises
 * occasional product updates — the API stores an email and nothing more.
 */

// Cached HTML served from the edge; the seat number is at most a minute stale,
// and the POST response still hands back the exact place in line.
export const revalidate = 60;

const TITLE = "Orpe early access — security review for AI-built apps";
const DESCRIPTION = `Join Orpe's early access list for new checks and product updates. Start a ${TRIAL_DAYS}-day free trial — ${TRIAL_SCANS_PER_DAY} scans a day — then Pro is $${PRO_MONTHLY_USD}/month for ${PRO_SCANS_PER_MONTH} scans of AI-built apps.`;

const YEARLY_AVAILABLE = yearlyPlanAvailable();
const YEARLY_CLAUSE = YEARLY_AVAILABLE
  ? `, or $${PRO_YEARLY_USD} a year (saves $${PRO_YEARLY_SAVINGS_USD})`
  : "";

export const metadata: Metadata = pageMetadata({
  path: "/waitlist",
  title: TITLE,
  description: DESCRIPTION,
});

const WAITLIST_FAQ = [
  {
    q: "Can I use Orpe right now?",
    a: `Yes. Orpe is available at orpe.xyz: sign in with Google or an email code to start a ${TRIAL_DAYS}-day free trial with ${TRIAL_SCANS_PER_DAY} scans a day — repo archive, single file or live URL — with all AI models included. After the trial, Pro is $${PRO_MONTHLY_USD} a month for ${PRO_SCANS_PER_MONTH} scans${YEARLY_CLAUSE}, billed through Dodo Payments. The live demo at /scan/demo is free and needs no account, and joining the early access list is optional.`,
  },
  {
    q: "What does the early access list get me?",
    a: "One email when there is something new worth sharing: new checks, new capabilities or early access openings. No card and no newsletter. Joining the list is not required to sign up or buy Pro.",
  },
  {
    q: "What does an Orpe scan include?",
    a: "36 built-in checks — 13 secret checks, 11 static-analysis rules and 12 malicious-code rules — plus dependency advisories from npm audit, then an AI red team, a blue team and a judge. Every finding carries evidence, a plain-English explanation and a fix prompt, alongside a presence audit for search and AI-answer visibility.",
  },
  {
    q: "What happens to the code I upload?",
    a: "The uploaded archive is deleted as soon as the scan finishes; the report does not need it. The report itself stays until you delete that scan or your account. AI findings are probabilistic, so a clean scan is not proof that an app is secure.",
  },
];

const WAITLIST_GRAPH = graph(
  webPageNode({
    path: "/waitlist",
    name: TITLE,
    description: DESCRIPTION,
    aboutApplication: true,
    dateModified: CONTENT_MODIFIED,
  }),
  breadcrumbNode([
    { name: "Home", path: "/" },
    { name: "Early access", path: "/waitlist" },
  ]),
  faqPageNode(WAITLIST_FAQ, "/waitlist")
);

const CHECKS_TODAY = [
  "Secrets — 13 checks for committed API keys, tokens and .env or secret files.",
  "Code flaws — 11 static-analysis rules for injection, XSS and unsafe filesystem or process use.",
  "Malicious code — 12 rules for obfuscated or dangerous payloads; suspicious code is reported, never executed.",
  "Dependencies — known advisories from npm audit across every lockfile in the archive.",
  "Presence — SEO, AI-answer visibility and social link-preview checks, with prioritized fixes.",
];

/** The real next place in line; a backend blip must not take the page down. */
async function nextInLine(): Promise<number> {
  try {
    return (await data.waitlist.count()) + 1;
  } catch {
    return 1;
  }
}

export default async function WaitlistPage() {
  const next = await nextInLine();

  return (
    <div className="landing flex min-h-svh flex-col bg-white">
      <JsonLd data={WAITLIST_GRAPH} />
      <header className="px-6">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-[#0A0A0A]"
            aria-label="Orpe home"
          >
            <BrandMark size={18} />
            <span className="font-display text-[13.5px] font-semibold tracking-[0.18em]">
              ORPE
            </span>
          </Link>
          <Link
            href="/sign-in"
            className="font-display text-[13px] font-semibold text-[#6B7280] transition-colors hover:text-[#0A0A0A]"
          >
            Sign in
          </Link>
        </div>
      </header>

      <WaitlistHero next={next} />

      {/* Server-rendered product facts below the form. The hero is a client
          component, so this is what crawlers and answer engines read in the
          first HTML response — kept to the same prices and limits as /product
          and the FAQ. */}
      <section
        aria-labelledby="about-orpe"
        className="border-t border-[#E5E5E5] bg-white px-6 py-14 md:py-16"
      >
        <div className="mx-auto max-w-6xl">
          <div className="max-w-[68ch]">
            <p className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-[#A1A1AA]">
              What Orpe does
            </p>
            <h2
              id="about-orpe"
              className="mt-3 font-display text-[clamp(26px,3.2vw,36px)] font-semibold leading-[1.1] tracking-[-0.025em] text-[#0A0A0A]"
            >
              Security review for the app you just built.
            </h2>
            <p className="mt-4 text-[15.5px] leading-relaxed text-[#4B5563]">
              Orpe attacks the app you just built and returns the leaked keys,
              auth holes and injection bugs an attacker would find first — each
              with evidence and a fix. Upload a project archive, check a single
              file, or point Orpe at a deployed URL. Deterministic scanners
              sweep the code first, then an AI red team proposes exploit paths,
              a blue team refutes weak claims, and a judge keeps only what the
              code supports.
            </p>
          </div>

          <div className="mt-10 grid gap-5 lg:grid-cols-2">
            <div className="rounded-2xl border border-[#E5E5E5] bg-[#FAFAFA] p-6 sm:p-7">
              <h3 className="font-display text-[17px] font-semibold tracking-[-0.01em] text-[#0A0A0A]">
                What Orpe checks today
              </h3>
              <ul className="mt-4 space-y-3">
                {CHECKS_TODAY.map((line) => (
                  <li
                    key={line}
                    className="text-[14.5px] leading-relaxed text-[#4B5563]"
                  >
                    {line}
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-2xl border border-[#E5E5E5] bg-[#FAFAFA] p-6 sm:p-7">
              <h3 className="font-display text-[17px] font-semibold tracking-[-0.01em] text-[#0A0A0A]">
                Available now — no wait required
              </h3>
              <p className="mt-4 text-[14.5px] leading-relaxed text-[#4B5563]">
                Signing in starts a {TRIAL_DAYS}-day free trial:{" "}
                {TRIAL_SCANS_PER_DAY} scans a day — repo archive, single file or
                live URL — with all AI models included. After the trial, Pro is
                ${PRO_MONTHLY_USD} a month for {PRO_SCANS_PER_MONTH} scans
                {YEARLY_AVAILABLE
                  ? `, or $${PRO_YEARLY_USD} a year (saves $${PRO_YEARLY_SAVINGS_USD})`
                  : ""}
                , billed through Dodo Payments and cancellable any time from
                the dashboard.
              </p>
              <p className="mt-4 text-[14.5px] leading-relaxed text-[#4B5563]">
                The list above is for updates, not access: leave an email and
                we&apos;ll send one message when new checks, new capabilities
                or early access openings are worth sharing. No card and no
                newsletter. Prefer to look first? The{" "}
                <Link
                  href="/scan/demo"
                  className="font-medium text-[#0A0A0A] underline underline-offset-2"
                >
                  live demo report
                </Link>{" "}
                is a complete real report, free with no account.
              </p>
            </div>
          </div>

          <div className="mt-10">
            <h2 className="font-display text-[clamp(22px,2.6vw,28px)] font-semibold leading-[1.15] tracking-[-0.02em] text-[#0A0A0A]">
              Early access FAQ
            </h2>
            <div className="mt-5 grid gap-3 md:grid-cols-2">
              {WAITLIST_FAQ.map((item) => (
                <section
                  key={item.q}
                  className="rounded-2xl border border-[#E5E5E5] bg-white p-5"
                >
                  <h3 className="font-display text-[15.5px] font-semibold text-[#0A0A0A]">
                    {item.q}
                  </h3>
                  <p className="mt-2 text-[14px] leading-relaxed text-[#5A6070]">
                    {item.a}
                  </p>
                </section>
              ))}
            </div>
          </div>

          <div className="mt-10 flex flex-wrap items-center gap-3">
            <Link
              href="/product"
              className="inline-flex items-center justify-center rounded-[10px] bg-[#171717] px-5 py-3 font-display text-[14px] font-semibold text-white transition-colors hover:bg-[#2A2A2A]"
            >
              See how Orpe works
            </Link>
            <Link
              href="/#pricing"
              prefetch={false}
              className="inline-flex items-center justify-center rounded-[10px] border border-[#D5DAE5] bg-white px-5 py-3 font-display text-[14px] font-semibold text-[#0A0A0A] transition-colors hover:border-[#B9C2D4] hover:bg-[#F6F8FC]"
            >
              Start your {TRIAL_DAYS}-day free trial
            </Link>
          </div>
        </div>
      </section>

      <div className="border-y border-[#E5E5E5] bg-[#FAFAFA] px-6">
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-1.5 py-4 text-center text-[12px] text-[#6B7280] sm:flex-row sm:justify-center sm:gap-5">
          <span>36 built-in checks + dependency advisories</span>
          <span aria-hidden="true" className="hidden text-[#D4D4D4] sm:inline">
            ·
          </span>
          <span>Archive or live URL</span>
          <span aria-hidden="true" className="hidden text-[#D4D4D4] sm:inline">
            ·
          </span>
          <span>A fix for every finding</span>
        </div>
      </div>

      <footer className="px-6 py-4">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[12px] text-[#6B7280]">
          <span>© 2026 Orpe</span>
          <nav aria-label="Orpe" className="flex flex-wrap gap-x-5 gap-y-1">
            <Link href="/about" className="transition-colors hover:text-[#0A0A0A]">
              About
            </Link>
            <Link href="/product" className="transition-colors hover:text-[#0A0A0A]">
              Product
            </Link>
            <Link href="/scan/demo" className="transition-colors hover:text-[#0A0A0A]">
              Live demo
            </Link>
            <Link href="/legal" className="transition-colors hover:text-[#0A0A0A]">
              All legal documents
            </Link>
            <Link href="/sign-in" className="transition-colors hover:text-[#0A0A0A]">
              Sign in
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
