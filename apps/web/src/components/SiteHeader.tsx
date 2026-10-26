import Link from "next/link";
import BrandMark from "./BrandMark";
import AuthControls from "./AuthControls";

/**
 * The site navbar, shared by the public pages. Never sticky: it scrolls away
 * with the page like any other row. On the landing it is passed `overlay`,
 * which makes it literally transparent — absolutely positioned over the hero
 * with no background and no border, so the lattice runs up behind it. Content
 * pages (product, pricing) mount the same row as a plain white header with
 * its hairline.
 */

const NAV = [
  { label: "Product", href: "/product" },
  { label: "Pricing", href: "/pricing" },
  { label: "Live demo", href: "/scan/demo" },
  { label: "Dashboard", href: "/dashboard" },
];

const CTA =
  "inline-flex items-center justify-center gap-2 rounded-lg px-5 py-3 text-[14px] font-semibold transition-colors";

export default function SiteHeader({ overlay = false }: { overlay?: boolean }) {
  return (
    <header className={overlay ? "absolute inset-x-0 top-0 z-20" : "border-b border-[#E8EBF2] bg-white"}>
      {/* Full-bleed: the brand presses the left viewport edge and the scan
          button the right, so the row reads end to end at any width. */}
      <div className="flex h-16 items-center gap-8 px-6">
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

        {/* Sign-in/sign-up when signed out, the avatar's account menu when
            signed in — directly against the scan CTA, right-aligned on
            mobile (nav hidden) and after the links on desktop. */}
        <AuthControls />

        <Link
          href="/dashboard"
          className={`${CTA} bg-[var(--hero-blue)] text-white hover:bg-[var(--hero-blue-hi)]`}
        >
          Start a scan
        </Link>
      </div>
    </header>
  );
}
