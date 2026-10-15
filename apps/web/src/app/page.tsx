import Link from "next/link";
import BrandMark from "@/components/BrandMark";
import Icon from "@/components/Icon";
import { SCAN_PHASES } from "@/components/scan-phases";

/**
 * The landing page: white paper, black type, one blue.
 *
 * A standard SaaS hero — nav, centered claim, two calls to action, a product
 * frame, three capability columns, and a footer with only links that exist.
 * The hero carries a royalty-free photograph across its full width, mirrored
 * into a symmetric field and lifted by one white halo behind the copy, so the
 * headline stays black-on-white while the blue reads as a designed backdrop
 * (tinted edges, white centre) rather than as a mood.
 *
 * Hero photograph: "Abstract Blue Geometric Pattern Background" from Pexels
 * (photo 32381943), used under the Pexels Licence — free for commercial use,
 * attribution not required. Cropped to 16:9 and mirrored in place.
 */

const NAV = [
  { label: "Live demo", href: "/scan/demo" },
  { label: "Dashboard", href: "/dashboard" },
];

const CHECKS = [
  {
    icon: "key" as const,
    title: "Secrets & keys",
    detail:
      "Regex, entropy and git-history sweeps for credentials the generator left in the source.",
  },
  {
    icon: "code" as const,
    title: "Injection flaws",
    detail:
      "SQL, command, template and XSS paths — the ones scaffolds leave open by default.",
  },
  {
    icon: "lock-open" as const,
    title: "Auth & access",
    detail:
      "Routes with no session check, missing role checks, and resources keyed by a client-supplied id.",
  },
];

const CTA =
  "inline-flex items-center justify-center gap-2 rounded-lg px-5 py-3 text-[14px] font-semibold transition-colors";

export default function Landing() {
  return (
    <main className="landing min-h-screen">
      <header className="border-b border-[#E8EBF2] bg-white">
        <div className="mx-auto flex h-16 max-w-[1120px] items-center gap-8 px-6">
          <Link href="/" className="flex items-center gap-2.5 text-[#0A0A0A]" aria-label="Secura home">
            <BrandMark size={20} />
            <span className="font-display text-[15px] font-semibold tracking-[0.18em]">
              SECURA
            </span>
          </Link>

          <nav className="ml-auto hidden items-center gap-8 text-[13.5px] text-[#5A6070] md:flex">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="transition-colors hover:text-[#0A0A0A]"
              >
                {item.label}
              </Link>
            ))}
          </nav>

          <Link
            href="/scan/new"
            className={`${CTA} bg-[var(--hero-blue)] text-white hover:bg-[var(--hero-blue-hi)] md:ml-0 ml-auto`}
          >
            Start a scan
          </Link>
        </div>
      </header>

      <section className="hero relative overflow-hidden bg-white">
        <div className="hero-photo" aria-hidden="true" />
        <div className="hero-wash" aria-hidden="true" />

        <div className="relative mx-auto max-w-[1120px] px-6 pb-14 pt-20 text-center md:pt-24">
          <span className="hero-pill">Free scan · no account needed</span>

          <h1 className="mx-auto mt-6 max-w-[20ch] font-display text-[clamp(34px,5.4vw,58px)] font-semibold leading-[1.06] tracking-[-0.03em] text-[#0A0A0A]">
            Security that keeps pace with how you{" "}
            <span className="hero-accent">create</span>.
          </h1>

          <p className="mx-auto mt-5 max-w-[58ch] text-[16px] leading-relaxed text-[#4B5563]">
            Secura reviews your codebase the moment you ship, and returns a
            prioritized report with a fix for every finding.
          </p>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/scan/new"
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

          <p className="mt-5 text-[12.5px] text-[#7A8290]">
            node_modules skipped automatically · max 500 MB per project · about
            30 seconds
          </p>
        </div>

        <div className="relative mx-auto max-w-[1120px] px-6 pb-16">
          <div className="hero-frame">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EDF0F6] px-5 py-3">
              <span className="flex items-center gap-2 text-[12.5px] text-[#5A6070]">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--hero-blue)]" aria-hidden="true" />
                What every scan runs
              </span>
              <span className="text-[12px] text-[#9AA1AE]">
                static analysis plus a live probe of the running app
              </span>
            </div>
            <ol className="grid grid-cols-1 gap-x-6 gap-y-3.5 px-5 py-5 sm:grid-cols-2 lg:grid-cols-3">
              {SCAN_PHASES.map((phase, i) => (
                <li key={phase} className="flex items-center gap-2.5 text-[13px] text-[#333A48]">
                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full border border-[#C9D6FB] bg-[#EFF4FF] text-[10.5px] font-semibold text-[#1F55E0]">
                    {i + 1}
                  </span>
                  {phase}
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <section className="border-t border-[#EDF0F6] bg-white">
        <div className="mx-auto grid max-w-[1120px] gap-10 px-6 py-16 md:grid-cols-3">
          {CHECKS.map((check) => (
            <div key={check.title}>
              <span className="grid h-9 w-9 place-items-center rounded-lg border border-[#DCE3F2] bg-[#EFF4FF] text-[#1F55E0]">
                <Icon name={check.icon} size={16} />
              </span>
              <h2 className="mt-4 font-display text-[15px] font-semibold text-[#0A0A0A]">
                {check.title}
              </h2>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-[#5A6070]">
                {check.detail}
              </p>
            </div>
          ))}
        </div>
      </section>

      <footer className="border-t border-[#EDF0F6] bg-white">
        <div className="mx-auto flex max-w-[1120px] flex-wrap items-center gap-x-10 gap-y-4 px-6 py-8 text-[12.5px] text-[#7A8290]">
          <span className="flex items-center gap-2.5 text-[#0A0A0A]">
            <BrandMark size={16} />
            <span className="font-display text-[12.5px] font-semibold tracking-[0.18em]">
              SECURA
            </span>
          </span>
          <nav className="flex flex-wrap gap-6">
            <Link href="/scan/new" className="transition-colors hover:text-[#0A0A0A]">
              New scan
            </Link>
            <Link href="/scan/demo" className="transition-colors hover:text-[#0A0A0A]">
              Live demo
            </Link>
            <Link href="/dashboard" className="transition-colors hover:text-[#0A0A0A]">
              Dashboard
            </Link>
          </nav>
          <span className="ml-auto">© 2026 Secura</span>
        </div>
      </footer>
    </main>
  );
}
