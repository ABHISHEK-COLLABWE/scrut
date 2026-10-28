import Link from "next/link";
import BrandMark from "./BrandMark";
import AuthControls from "./AuthControls";

/**
 * The site navbar, shared by the public pages. Never sticky: it scrolls away
 * with the page like any other row. On the landing it is passed `overlay`,
 * which makes it literally transparent — absolutely positioned over the hero
 * with no background and no border — and `nav`, which swaps the default route
 * links for in-page anchors (Product / FAQs, the AgenForce pattern).
 * No navbar CTA: the hero's own buttons carry the scan action, and the account
 * controls sit as plain black text links.
 *
 * `minimal` drops the route links entirely — the legal documents show the app
 * name and the account controls only, since their reader is already inside the
 * site and those three links are what the footer is for.
 */

const NAV = [
  { label: "Product", href: "/product" },
  { label: "Live demo", href: "/scan/demo" },
  { label: "Dashboard", href: "/dashboard" },
];

export default function SiteHeader({
  overlay = false,
  nav,
  minimal = false,
}: {
  overlay?: boolean;
  /** Replace the default route links — used on the landing for anchors. */
  nav?: { label: string; href: string }[];
  /** Brand and account controls only, no route links. */
  minimal?: boolean;
}) {
  const items = minimal ? [] : (nav ?? NAV);
  return (
    <header className={overlay ? "absolute inset-x-0 top-0 z-20" : "border-b border-[#E8EBF2] bg-white"}>
      {/* Full-bleed: the brand presses the left viewport edge and the scan
          button the right, so the row reads end to end at any width. */}
      <div
        className={`flex h-16 items-center gap-8 px-6 ${items.length === 0 ? "justify-between" : ""}`}
      >
        <Link href="/" className="flex items-center gap-2.5 text-[#0A0A0A]" aria-label="Secura home">
          <BrandMark size={20} />
          <span className="font-display text-[15px] font-semibold tracking-[0.18em]">
            SECURA
          </span>
        </Link>

        {items.length > 0 && (
          <nav className="ml-auto hidden items-center gap-8 text-[13.5px] text-[#5A6070] md:flex">
            {items.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className="transition-colors hover:text-[#0A0A0A]"
              >
                {item.label}
              </Link>
            ))}
          </nav>
        )}

        {/* Sign-in/sign-up when signed out, the avatar's account menu when
            signed in. With the CTA gone there is room for both at 390px. */}
        <AuthControls />
      </div>
    </header>
  );
}
