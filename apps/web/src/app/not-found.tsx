import type { Metadata } from "next";
import Link from "next/link";
import BrandMark from "@/components/BrandMark";

/**
 * Branded 404. Next serves a real 404 status and adds `noindex`; this replaces
 * the bare framework message with a way back into the crawlable pages, and
 * renders without Clerk, the footer video or any client island.
 */
export const metadata: Metadata = {
  title: "Page not found — Orpe",
  description: "The page you asked for does not exist or has moved.",
  robots: { index: false, follow: true },
};

const CTA =
  "inline-flex items-center justify-center rounded-lg px-5 py-3 text-[14px] font-semibold transition-colors";

export default function NotFound() {
  return (
    <main className="landing flex min-h-screen flex-col bg-white">
      <header className="px-6">
        <div className="flex h-16 items-center">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-[#0A0A0A]"
            aria-label="Orpe home"
          >
            <BrandMark size={20} />
            <span className="font-display text-[15px] font-semibold tracking-[0.18em]">
              ORPE
            </span>
          </Link>
        </div>
      </header>

      <section className="mx-auto flex w-full max-w-[1120px] flex-1 flex-col justify-center px-6 py-20">
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#8A8A83]">
          404 · Page not found
        </p>
        <h1 className="mt-4 max-w-[18ch] font-display text-[clamp(34px,6vw,56px)] font-semibold leading-[1.04] tracking-[-0.03em] text-[#0A0A0A]">
          This page does not exist.
        </h1>
        <p className="mt-5 max-w-[52ch] text-[16px] leading-relaxed text-[#5A6070]">
          The address may have moved or never existed. Head back to the
          homepage, see how Orpe works, or open the free live demo report.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Link
            href="/"
            className={`${CTA} bg-[#171717] text-white hover:bg-[#2A2A2A]`}
          >
            Back to Orpe
          </Link>
          <Link
            href="/product"
            className={`${CTA} border border-[#E5E5E5] text-[#0A0A0A] hover:bg-[#FAFAFA]`}
          >
            How Orpe works
          </Link>
          <Link
            href="/scan/demo"
            className={`${CTA} border border-[#E5E5E5] text-[#0A0A0A] hover:bg-[#FAFAFA]`}
          >
            Live demo report
          </Link>
        </div>
      </section>
    </main>
  );
}
