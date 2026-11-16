import Link from "next/link";
import BrandMark from "./BrandMark";
import { LEGAL_LINKS, legalPath } from "@/lib/legal/links";

type FooterLink = { label: string; href: string; external?: boolean };

const COLUMNS: { title: string; links: FooterLink[] }[] = [
  {
    title: "Product",
    links: [
      { label: "The report", href: "/#product" },
      { label: "Pricing", href: "/#pricing" },
      { label: "FAQs", href: "/#faqs" },
    ],
  },
  {
    title: "Try it",
    links: [
      { label: "Live demo", href: "/scan/demo" },
      { label: "Dashboard", href: "/dashboard" },
      { label: "Start a free scan", href: "/dashboard" },
    ],
  },
  {
    title: "Company",
    links: [
      {
        label: "GitHub",
        href: "https://github.com/ABHISHEK-COLLABWE/loopguard",
        external: true,
      },
      {
        label: "Report an issue",
        href: "https://github.com/ABHISHEK-COLLABWE/loopguard/issues",
        external: true,
      },
    ],
  },
];

const linkClass = "transition-colors hover:text-[#0A0A0A]";

/** Site-wide footer: the brand statement, the product columns, and every
 *  legal document listed one by one instead of hidden behind an index.
 *  `minimal` drops the product columns for the legal pages, whose sidebar
 *  already carries the page index. */
export default function SiteFooter({ minimal = false }: { minimal?: boolean }) {
  return (
    <footer className="border-t border-[#EDF0F6] bg-white">
      {/* pb-32 keeps the last legal row clear of the fixed chat bubble,
          which sits 88px tall at the viewport's bottom-right. */}
      <div className="mx-auto max-w-6xl px-6 pb-32 pt-14">
        <div
          className={
            minimal
              ? ""
              : "grid gap-10 md:grid-cols-[1.4fr_1fr_1fr_1fr] md:gap-12"
          }
        >
          <div>
            <Link
              href="/"
              className="flex items-center gap-2.5 text-[#0A0A0A]"
              aria-label="RepoRadar home"
            >
              <BrandMark size={18} />
              <span className="font-display text-[15px] font-bold tracking-[0.14em]">
                REPORADAR
              </span>
            </Link>
            <p className="mt-4 max-w-[32ch] text-[15px] leading-relaxed text-[#6B7280]">
              Your next big idea deserves a secure launch.
            </p>
            <p className="mt-4 max-w-[40ch] text-[11.5px] leading-relaxed text-[#9AA1B0]">
              © 2026 RepoRadar · Payments are processed by Dodo Payments, our
              merchant of record.
            </p>
          </div>

          {!minimal &&
            COLUMNS.map((col) => (
              <div key={col.title}>
                <p className="text-[13px] font-semibold uppercase tracking-[0.12em] text-[#0A0A0A]">
                  {col.title}
                </p>
                <ul className="mt-4 flex flex-col gap-2.5 text-[13.5px] text-[#6B7280]">
                  {col.links.map((link) => (
                    <li key={link.label}>
                      {link.external ? (
                        <a
                          href={link.href}
                          target="_blank"
                          rel="noreferrer"
                          className={linkClass}
                        >
                          {link.label}
                        </a>
                      ) : (
                        <Link href={link.href} className={linkClass}>
                          {link.label}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
        </div>

        <div className="mt-12 border-t border-[#EDF0F6] pt-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#71717A]">
            Legal
          </p>
          <ul className="mt-3 grid grid-cols-2 gap-x-6 gap-y-1.5 text-[12px] leading-[1.25] text-[#7A8290] sm:grid-cols-3 lg:grid-cols-4">
            {LEGAL_LINKS.map((doc) => (
              <li key={doc.slug} className="text-[12px] leading-[1.25]">
                <Link href={legalPath(doc.slug)} className={linkClass}>
                  {doc.title}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </footer>
  );
}
