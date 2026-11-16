import Link from "next/link";
import BrandMark from "./BrandMark";

/** Site-wide footer: brand, product links, the legal index link, the year.
 *  `minimal` drops the product links — a legal document's footer carries the
 *  brand, the merchant-of-record note and the way back to the index, no more. */
export default function SiteFooter({ minimal = false }: { minimal?: boolean }) {
  return (
    <footer className="border-t border-[#EDF0F6] bg-white">
      <div className="mx-auto max-w-[1120px] px-6 py-10">
        <div className="flex flex-wrap items-start justify-between gap-x-10 gap-y-6">
          <div>
            <Link href="/" className="flex items-center gap-2.5 text-[#0A0A0A]" aria-label="Vulnix home">
              <BrandMark size={16} />
              <span className="font-display text-[12.5px] font-semibold tracking-[0.18em]">
                VULNIX
              </span>
            </Link>
            <p className="mt-2 max-w-[36ch] text-[12.5px] leading-relaxed text-[#7A8290]">
              Security review for the app you just built.
            </p>
          </div>

          {!minimal && (
            <nav aria-label="Product" className="flex flex-wrap gap-x-8 gap-y-2 text-[12.5px] text-[#7A8290]">
              <Link href="/product" className="transition-colors hover:text-[#0A0A0A]">
                Product
              </Link>
              <Link href="/scan/demo" className="transition-colors hover:text-[#0A0A0A]">
                Live demo
              </Link>
              <Link href="/dashboard" className="transition-colors hover:text-[#0A0A0A]">
                Dashboard
              </Link>
            </nav>
          )}
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[#EDF0F6] pt-5 text-[11.5px] text-[#9AA1B0]">
          <span>© 2026 Vulnix</span>
          <span>Payments are processed by Dodo Payments, our merchant of record.</span>
          <Link
            href="/legal"
            className="ml-auto underline underline-offset-2 transition-colors hover:text-[#0A0A0A]"
          >
            All legal documents
          </Link>
        </div>
      </div>
    </footer>
  );
}
