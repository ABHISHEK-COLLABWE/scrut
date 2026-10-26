import Link from "next/link";
import Icon from "@/components/Icon";
import ScanField from "@/components/ScanField";
import SecurityChecksLockup from "@/components/SecurityChecksLockup";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";

/**
 * The landing page: white paper, black type, one blue.
 *
 * The hero (nav over the lattice, claim, two calls to action, the interactive
 * dot-lattice field), then the footer — the page is intentionally just that
 * now; the dashboard capture section that used to sit between them is gone.
 */

const CTA =
  "inline-flex items-center justify-center gap-2 rounded-lg px-5 py-3 text-[14px] font-semibold transition-colors";

export default function Landing() {
  return (
    <main className="landing relative min-h-screen">
      {/* The navbar sits over the hero, literally transparent: no background,
          no border — the lattice and wash run up behind it. */}
      <SiteHeader overlay />

      <section className="hero relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-white">
        <div className="hero-photo" aria-hidden="true" />
        <ScanField className="scan-field" />
        <div className="hero-wash" aria-hidden="true" />

        <div className="relative mx-auto max-w-[1120px] px-6 py-16 text-center">
          <div className="relative mx-auto w-fit">
            <SecurityChecksLockup className="pointer-events-none mx-auto w-fit lg:absolute lg:-top-16 lg:right-0 lg:mx-0" />
            <h1 className="mx-auto mt-6 max-w-[20ch] font-display text-[clamp(34px,5.4vw,58px)] font-semibold leading-[1.06] tracking-[-0.03em] text-[#0A0A0A]">
              Security that keeps pace with how you{" "}
              <span className="hero-accent">create</span>.
            </h1>
          </div>

          <p className="mx-auto mt-5 max-w-[58ch] text-[16px] leading-relaxed text-[#4B5563]">
            Secura reviews your codebase the moment you ship, and returns a
            prioritized report with a fix for every finding.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/dashboard"
              className={`${CTA} bg-[var(--hero-blue)] text-white hover:bg-[var(--hero-blue-hi)]`}
            >
              Scan your project
              <Icon name="arrow-right" size={15} />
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
