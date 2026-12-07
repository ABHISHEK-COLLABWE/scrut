import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import JsonLd from "@/components/JsonLd";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";
import {
  breadcrumbNode,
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
 * finding.
 */

const TITLE = "Security scanning for AI-built apps — Scrut";
/**
 * The cap routes enforce is the cap copy quotes: both places read the one
 * value in lib/upload-limit, so the two can never drift again. (The 150 MB
 * literal that used to live here had drifted below the actual 500 MB knob.)
 */
const UPLOAD_CAP = advertisedUploadMb();
const DESCRIPTION = `Upload a project up to ${UPLOAD_CAP} MB or scan a live URL. Scrut runs secret, static-analysis and dependency scanners plus an AI red team, and returns a ranked report with a fix for every finding.`;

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

const PRODUCT_GRAPH = graph(
  webPageNode({
    path: "/product",
    name: TITLE,
    description: DESCRIPTION,
    aboutApplication: true,
  }),
  breadcrumbNode([
    { name: "Home", path: "/" },
    { name: "Product", path: "/product" },
  ]),
  {
    "@type": "HowTo",
    name: "Scan an AI-built app with Scrut",
    description:
      "Upload the project, let the deterministic scanners and AI red team probe it, then fix what the report ranks highest.",
    step: STEPS.map((step, index) => ({
      "@type": "HowToStep",
      position: index + 1,
      name: step.title,
      text: step.body,
    })),
  }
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

      <section className="border-t border-[#EDF0F6] bg-white">
        <div className="mx-auto grid max-w-[1120px] gap-10 px-6 pb-16 pt-12 md:grid-cols-3">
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

      <section className="border-t border-[#EDF0F6] bg-white">
        <div className="mx-auto max-w-[1160px] px-6 pb-20 pt-12">
          <figure className="overflow-hidden rounded-xl border border-[#E7E7E3] bg-white shadow-[0_18px_50px_-18px_rgba(24,36,60,0.28)]">
            <div
              className="flex items-center gap-1.5 border-b border-[#E7E7E3] bg-[#FAFAF8] px-3 py-2"
              aria-hidden="true"
            >
              <span className="h-2.5 w-2.5 rounded-full bg-[#E5E5E0]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#E5E5E0]" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#E5E5E0]" />
              <span className="ml-3 rounded-full bg-white px-2.5 py-0.5 font-mono text-[10px] text-[#8A8A83]">
                scrut · dashboard
              </span>
            </div>
            {/* Bump ?v= whenever public/dashboard-live.png is re-captured —
                the dev image optimizer caches by URL and would
                otherwise serve a stale capture. Last: light3. */}
            <Image
              src="/dashboard-live.png?v=light7"
              alt="The Scrut dashboard — a drop-your-project starter, four metric cards, the Threat Anomalies wave, and the findings table"
              width={1280}
              height={1333}
              className="h-auto w-full"
            />
          </figure>
          <div className="mt-10 flex flex-wrap items-center gap-3">
            <Link
              href="/#pricing"
              prefetch={false}
              className={`${CTA} bg-[var(--hero-blue)] text-white hover:bg-[var(--hero-blue-hi)]`}
            >
              Get Pro
            </Link>
          </div>
        </div>
      </section>

      <SiteFooter />
    </main>
  );
}
