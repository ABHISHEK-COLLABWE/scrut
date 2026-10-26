import Link from "next/link";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";

/**
 * /pricing — the honest pricing page for as long as charging doesn't exist
 * yet: there is no billing in the product, so the page says exactly that.
 * No invented plans, no stand-in numbers — when paid tiers arrive they get
 * announced here, which keeps this page true instead of aspirational.
 */

export const metadata = {
  title: "Pricing — Secura",
};

const INCLUDED = [
  {
    title: "Full scans",
    body: "Upload a zip of the app you just built and get the prioritized findings report — evidence and a fix for every finding.",
  },
  {
    title: "The dashboard",
    body: "Risk score, scan history, and the Threat Anomalies trend, so you can watch the follow-up runs move the number.",
  },
  {
    title: "The live demo, any time",
    body: "The full report on a real scanned project reads like the product — no sign-up gate.",
  },
];

const CTA =
  "inline-flex items-center justify-center gap-2 rounded-lg px-5 py-3 text-[14px] font-semibold transition-colors";

export default function PricingPage() {
  return (
    <main className="landing min-h-screen">
      <SiteHeader />

      <section className="bg-white">
        <div className="mx-auto max-w-[1120px] px-6 pb-14 pt-16">
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#8A8A83]">
            Pricing
          </p>
          <h2 className="mt-4 max-w-[20ch] font-display text-[clamp(30px,4vw,44px)] font-semibold leading-[1.08] tracking-[-0.02em] text-[#0A0A0A]">
            Nothing to pay yet.
          </h2>
          <p className="mt-5 max-w-[60ch] text-[16px] leading-relaxed text-[#4B5563]">
            Secura has no paid plans today — no card, no trial, nothing to
            configure. Bring a project to the dashboard and run the scan.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              href="/dashboard"
              className={`${CTA} bg-[var(--hero-blue)] text-white hover:bg-[var(--hero-blue-hi)]`}
            >
              Start a scan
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
        <div className="mx-auto max-w-[1120px] px-6 pb-20 pt-12">
          <div className="rounded-xl border border-[#E7E7E3] bg-white p-6 shadow-[0_18px_50px_-30px_rgba(24,36,60,0.25)] sm:p-8">
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#8A8A83]">
              What that includes today
            </p>
            <div className="mt-6 grid gap-8 md:grid-cols-3">
              {INCLUDED.map((item) => (
                <div key={item.title} className="flex gap-3">
                  <span
                    aria-hidden="true"
                    className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#0A0A0A]"
                  />
                  <div>
                    <h3 className="font-display text-[15.5px] font-semibold text-[#0A0A0A]">
                      {item.title}
                    </h3>
                    <p className="mt-2 text-[14px] leading-relaxed text-[#5A6070]">
                      {item.body}
                    </p>
                  </div>
                </div>
              ))}
            </div>
            <p className="mt-8 border-t border-[#EDF0F6] pt-5 text-[13px] leading-relaxed text-[#7A8290]">
              When paid plans exist, they will be announced on this page — and
              nothing changes for scans you have already run.
            </p>
          </div>
        </div>
      </section>

      <SiteFooter />
    </main>
  );
}
