import Link from "next/link";
import SiteFooter from "./SiteFooter";
import SiteHeader from "./SiteHeader";
import { LEGAL_LINKS, legalPath } from "@/lib/legal/links";
import { LEGAL_PROFILE } from "@/lib/legal/profile";

/** Shared chrome and document index for every page under /legal. */
export default function LegalShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="landing min-h-screen bg-white">
      <SiteHeader minimal staticAuth />

      <div className="mx-auto max-w-[1120px] px-6 pb-20 pt-12">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,220px)_minmax(0,1fr)] lg:gap-14">
          <aside className="lg:sticky lg:top-10 lg:self-start">
            <p className="hidden font-mono text-[10.5px] uppercase tracking-[0.2em] text-[#9AA1B0] lg:block">
              Legal
            </p>

            {/* Mobile: collapsed index so sixteen links do not bury the page. */}
            <details className="mt-3 rounded-lg border border-[#E7E7E3] px-3 py-2 lg:hidden">
              <summary className="cursor-pointer font-mono text-[11.5px] text-[#5A6070]">
                All {LEGAL_LINKS.length} documents
              </summary>
              <nav className="mt-2 grid gap-1 pb-1" aria-label="Legal documents">
                {LEGAL_LINKS.map((doc) => (
                  <Link
                    key={doc.slug}
                    href={legalPath(doc.slug)}
                    className="flex gap-2 text-[12.5px] text-[#5A6070] hover:text-[#0A0A0A]"
                  >
                    <span className="font-mono text-[10.5px] text-[#B0B7C3]">
                      {String(doc.number).padStart(2, "0")}
                    </span>
                    {doc.title}
                  </Link>
                ))}
              </nav>
            </details>

            <nav className="mt-3 hidden gap-0.5 lg:grid" aria-label="Legal documents">
              {LEGAL_LINKS.map((doc) => (
                <Link
                  key={doc.slug}
                  href={legalPath(doc.slug)}
                  className="flex gap-2 rounded px-2 py-1.5 text-[12.5px] leading-snug text-[#5A6070] transition-colors hover:bg-[#F6F8FC] hover:text-[#0A0A0A]"
                >
                  <span className="font-mono text-[10.5px] text-[#B0B7C3]">
                    {String(doc.number).padStart(2, "0")}
                  </span>
                  <span>{doc.title}</span>
                </Link>
              ))}
            </nav>

            <div className="mt-5 hidden border-t border-[#EDF0F6] px-2 pt-4 text-[11.5px] leading-relaxed text-[#8A8A83] lg:block">
              <p>
                Questions about these documents?{" "}
                <a
                  href={`mailto:${LEGAL_PROFILE.legalEmail}`}
                  className="underline underline-offset-2 hover:text-[#0A0A0A]"
                >
                  {LEGAL_PROFILE.legalEmail}
                </a>
              </p>
            </div>
          </aside>

          <div className="min-w-0">{children}</div>
        </div>
      </div>

      <SiteFooter minimal />
    </main>
  );
}
