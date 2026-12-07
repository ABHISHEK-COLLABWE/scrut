import type { Metadata } from "next";
import Link from "next/link";
import { data } from "@scrut/db";
import BrandMark from "@/components/BrandMark";
import JsonLd from "@/components/JsonLd";
import WaitlistHero from "@/components/waitlist/WaitlistHero";
import { breadcrumbNode, graph, pageMetadata, webPageNode } from "@/lib/seo";

/**
 * A one-page waitlist, not a second landing page. The page is a single
 * composition — claim, email, pass — with a proof line and the footer under
 * it. It reuses the landing's type and tokens (`.landing`) but none of its
 * sections, and it never touches the live site's pages.
 *
 * The pass shows the honest next number in line: a real `WaitlistEntry` count,
 * never a made-up waitlist size.
 */

// Cached HTML served from the edge; the seat number is at most a minute stale,
// and the POST response still hands back the exact place in line.
export const revalidate = 60;

const TITLE = "Scrut founding beta — early access and a locked price";
const DESCRIPTION =
  "Join the founding beta: early access and a locked Pro price. Scrut attacks the app you just built and returns the leaked keys, auth holes and injection bugs an attacker would find first — each with a fix.";

export const metadata: Metadata = pageMetadata({
  path: "/waitlist",
  title: TITLE,
  description: DESCRIPTION,
});

const WAITLIST_GRAPH = graph(
  webPageNode({
    path: "/waitlist",
    name: TITLE,
    description: DESCRIPTION,
    aboutApplication: true,
  }),
  breadcrumbNode([
    { name: "Home", path: "/" },
    { name: "Founding beta", path: "/waitlist" },
  ])
);

/** The real next place in line; a backend blip must not take the page down. */
async function nextInLine(): Promise<number> {
  try {
    return (await data.waitlist.count()) + 1;
  } catch {
    return 1;
  }
}

export default async function WaitlistPage() {
  const next = await nextInLine();

  return (
    <div className="landing flex min-h-svh flex-col bg-white">
      <JsonLd data={WAITLIST_GRAPH} />
      <header className="px-6">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-[#0A0A0A]"
            aria-label="Scrut home"
          >
            <BrandMark size={18} />
            <span className="font-display text-[13.5px] font-semibold tracking-[0.18em]">
              SCRUT
            </span>
          </Link>
          <Link
            href="/sign-in"
            className="font-display text-[13px] font-semibold text-[#6B7280] transition-colors hover:text-[#0A0A0A]"
          >
            Sign in
          </Link>
        </div>
      </header>

      <WaitlistHero next={next} />

      <div className="border-y border-[#E5E5E5] bg-[#FAFAFA] px-6">
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-1.5 py-4 text-center text-[12px] text-[#6B7280] sm:flex-row sm:justify-center sm:gap-5">
          <span>36 built-in checks + dependency advisories</span>
          <span aria-hidden="true" className="hidden text-[#D4D4D4] sm:inline">
            ·
          </span>
          <span>Archive or live URL</span>
          <span aria-hidden="true" className="hidden text-[#D4D4D4] sm:inline">
            ·
          </span>
          <span>A fix for every finding</span>
        </div>
      </div>

      <footer className="px-6 py-4">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[12px] text-[#6B7280]">
          <span>© 2026 Scrut</span>
          <nav aria-label="Scrut" className="flex flex-wrap gap-x-5 gap-y-1">
            <Link href="/product" className="transition-colors hover:text-[#0A0A0A]">
              Product
            </Link>
            <Link href="/scan/demo" className="transition-colors hover:text-[#0A0A0A]">
              Live demo
            </Link>
            <Link href="/legal" className="transition-colors hover:text-[#0A0A0A]">
              All legal documents
            </Link>
            <Link href="/sign-in" className="transition-colors hover:text-[#0A0A0A]">
              Sign in
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
