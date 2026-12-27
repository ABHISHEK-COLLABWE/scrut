import Link from "next/link";
import BrandMark from "./BrandMark";
import AuthControls from "./AuthControls";
import HoverPrefetchLink from "./HoverPrefetchLink";
import MobileNav from "./MobileNav";
import { AUTH_BUTTON } from "./authButton";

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
 *
 * `staticAuth` swaps the Clerk-aware `AuthControls` island for plain links to
 * /sign-in and /sign-up. Content pages (/product, /about, /legal) use it so
 * they do not pull ~490 KB of Clerk JavaScript and a third-party preconnect
 * just to show two buttons a signed-out visitor can already reach directly.
 */

const NAV = [
  { label: "Product", href: "/product" },
  { label: "Live demo", href: "/scan/demo" },
  { label: "Waitlist", href: "/waitlist" },
  { label: "Dashboard", href: "/dashboard" },
];

const NAV_ITEM = "transition-colors hover:text-[#0A0A0A]";

export default function SiteHeader({
  overlay = false,
  nav,
  minimal = false,
  staticAuth = false,
}: {
  overlay?: boolean;
  /** Replace the default route links — used on the landing for anchors. */
  nav?: { label: string; href: string }[];
  /** Brand and account controls only, no route links. */
  minimal?: boolean;
  /** Render plain sign-in/sign-up links instead of the Clerk-aware island. */
  staticAuth?: boolean;
}) {
  const items = minimal ? [] : (nav ?? NAV);
  return (
    <header className={overlay ? "absolute inset-x-0 top-0 z-20" : "relative z-30 border-b border-[#E8EBF2] bg-white"}>
      {/* Full-bleed: the brand presses the left viewport edge and the scan
          button the right, so the row reads end to end at any width. */}
      <div
        className={`flex h-16 items-center gap-4 px-6 sm:gap-8 ${items.length === 0 ? "justify-between" : ""}`}
      >
        <Link href="/" className="flex items-center gap-2.5 text-[#0A0A0A]" aria-label="Orpe home">
          <BrandMark size={20} />
          {/* Below ~360px the wordmark and the two account buttons cannot
              share the row; the mark alone still identifies the site. */}
          <span className="hidden font-display text-[15px] font-semibold tracking-[0.18em] min-[360px]:inline">
            ORPE
          </span>
        </Link>

        {items.length > 0 && (
          <nav className="ml-auto hidden items-center gap-8 text-[13.5px] text-[#5A6070] md:flex">
            {items.map((item) =>
              /* Route links warm on hover-intent; the landing swaps in
                 in-page anchors ("#product"), which have nothing to prefetch. */
              item.href.startsWith("/") ? (
                <HoverPrefetchLink
                  key={item.href}
                  href={item.href}
                  className={NAV_ITEM}
                >
                  {item.label}
                </HoverPrefetchLink>
              ) : (
                <Link
                  key={item.href}
                  href={item.href}
                  className={NAV_ITEM}
                >
                  {item.label}
                </Link>
              )
            )}
          </nav>
        )}

        {/* On phones the account controls keep to the right edge and the
            burger opens the links the nav has no room for; from md up the
            nav's ml-auto does the pushing instead. */}
        <div className={`flex items-center gap-2 ${items.length === 0 ? "" : "ml-auto md:ml-0"}`}>
          {staticAuth ? (
            <div className="flex items-center gap-3">
              <Link href="/sign-in" className={AUTH_BUTTON}>
                Sign in
              </Link>
              <Link href="/sign-up" className={AUTH_BUTTON}>
                Sign up
              </Link>
            </div>
          ) : (
            <AuthControls />
          )}
          <MobileNav items={items} />
        </div>
      </div>
    </header>
  );
}
