import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@vibesec/db";
import BrandMark from "@/components/BrandMark";
import WaitlistHero from "@/components/waitlist/WaitlistHero";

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

export const metadata: Metadata = {
  title: "Secura founding beta — Pro free for the whole beta",
  description:
    "Join the founding beta: Pro free while it runs. Secura attacks the app you just built and returns the leaked keys, auth holes and injection bugs an attacker would find first — each with a fix.",
  alternates: { canonical: "https://securoapp.vercel.app/waitlist" },
  openGraph: {
    title: "Secura founding beta — Pro free for the whole beta",
    description:
      "Security review for the app you just built. Join the founding beta — Pro free while it runs.",
    url: "https://securoapp.vercel.app/waitlist",
    siteName: "Secura",
    type: "website",
    images: [
      {
        url: "https://securoapp.vercel.app/og.webp",
        width: 1200,
        height: 630,
        alt: "Secura — security review built for the way you vibe-code",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Secura founding beta — Pro free for the whole beta",
    description:
      "Security review for the app you just built. Join the founding beta — Pro free while it runs.",
    images: ["https://securoapp.vercel.app/og.webp"],
  },
};

/** The real next place in line; a DB blip must not take the page down. */
async function nextInLine(): Promise<number> {
  try {
    return (await prisma.waitlistEntry.count()) + 1;
  } catch {
    return 1;
  }
}

export default async function WaitlistPage() {
  const next = await nextInLine();

  return (
    <div className="landing flex min-h-svh flex-col bg-white">
      <header className="px-6">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between">
          <Link
            href="/"
            className="flex items-center gap-2.5 text-[#0A0A0A]"
            aria-label="Secura home"
          >
            <BrandMark size={18} />
            <span className="font-display text-[13.5px] font-semibold tracking-[0.18em]">
              SECURA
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
          <span>220+ checks per scan</span>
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
          <span>© 2026 Secura</span>
          <nav aria-label="Secura" className="flex flex-wrap gap-x-5 gap-y-1">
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
