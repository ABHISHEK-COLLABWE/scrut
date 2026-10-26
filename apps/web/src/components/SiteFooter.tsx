import Link from "next/link";
import BrandMark from "./BrandMark";

/** Site-wide footer: brand, the public links, the year. */
export default function SiteFooter() {
  return (
    <footer className="border-t border-[#EDF0F6] bg-white">
      <div className="mx-auto flex max-w-[1120px] flex-wrap items-center gap-x-10 gap-y-4 px-6 py-8 text-[12.5px] text-[#7A8290]">
        <span className="flex items-center gap-2.5 text-[#0A0A0A]">
          <BrandMark size={16} />
          <span className="font-display text-[12.5px] font-semibold tracking-[0.18em]">
            SECURA
          </span>
        </span>
        <nav className="flex flex-wrap gap-6">
          <Link href="/product" className="transition-colors hover:text-[#0A0A0A]">
            Product
          </Link>
          <Link href="/pricing" className="transition-colors hover:text-[#0A0A0A]">
            Pricing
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
  );
}
