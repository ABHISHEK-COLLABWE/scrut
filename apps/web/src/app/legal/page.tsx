import type { Metadata } from "next";
import Link from "next/link";
import JsonLd from "@/components/JsonLd";
import LegalShell from "@/components/LegalShell";
import { LEGAL_LINKS, legalPath } from "@/lib/legal/links";
import { LEGAL_PROFILE } from "@/lib/legal/profile";
import { OG_IMAGE, breadcrumbNode, graph, webPageNode } from "@/lib/seo";

const DESCRIPTION =
  "Privacy, terms, billing, AI processing, security and enterprise documents for Secura.";

export const metadata: Metadata = {
  title: "Legal — Secura",
  description: DESCRIPTION,
  alternates: { canonical: "/legal" },
  openGraph: {
    type: "website",
    siteName: "Secura",
    locale: "en_US",
    title: "Legal — Secura",
    description: DESCRIPTION,
    url: "/legal",
    images: [OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: "Legal — Secura",
    description: DESCRIPTION,
    images: [OG_IMAGE.url],
  },
};

const LEGAL_GRAPH = graph(
  webPageNode({
    path: "/legal",
    name: "Legal — Secura",
    description: DESCRIPTION,
    type: "CollectionPage",
  }),
  breadcrumbNode([
    { name: "Home", path: "/" },
    { name: "Legal", path: "/legal" },
  ])
);

const TIERS = ["Essential", "High", "Medium", "Conditional"] as const;

const TIER_NOTE: Record<(typeof TIERS)[number], string> = {
  Essential: "The core agreement for everyone who uses Secura.",
  High: "Money, data handling and security practices.",
  Medium: "Expectations for availability, support and intellectual property.",
  Conditional: "Applies only when an enterprise agreement is signed, or is a statement of current vendors.",
};

export default function LegalIndexPage() {
  return (
    <LegalShell>
      <JsonLd data={LEGAL_GRAPH} />
      <div>
        <p className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-[#8A8A83]">
          Legal
        </p>
        <h1 className="mt-4 max-w-[26ch] font-display text-[clamp(30px,4vw,42px)] font-semibold leading-[1.08] tracking-[-0.02em] text-[#0A0A0A]">
          How Secura handles your code, your money and your data.
        </h1>
        <p className="mt-5 max-w-[70ch] text-[16px] leading-relaxed text-[#4B5563]">
          The documents below govern the service. They are written to match what
          the product actually does — Clerk for identity, Dodo Payments for
          billing, and named processors for everything else. Last updated{" "}
          {LEGAL_PROFILE.updated}.
        </p>

        <div className="mt-10 space-y-10">
          {TIERS.map((tier) => {
            const docs = LEGAL_LINKS.filter((doc) => doc.tier === tier);
            return (
              <section key={tier} aria-labelledby={`tier-${tier}`}>
                <div className="flex flex-wrap items-baseline gap-3 border-b border-[#E7E7E3] pb-3">
                  <h2
                    id={`tier-${tier}`}
                    className="font-display text-[17px] font-semibold tracking-[-0.01em] text-[#0A0A0A]"
                  >
                    {tier}
                  </h2>
                  <p className="text-[12.5px] text-[#7A8290]">{TIER_NOTE[tier]}</p>
                </div>
                <ul className="mt-1 divide-y divide-[#EFEFEB]">
                  {docs.map((doc) => (
                    <li key={doc.slug}>
                      <Link
                        href={legalPath(doc.slug)}
                        className="group flex flex-wrap items-baseline gap-x-4 gap-y-1 py-3.5 transition-colors hover:text-[#0A0A0A]"
                      >
                        <span className="w-6 shrink-0 font-mono text-[10.5px] text-[#B0B7C3]">
                          {String(doc.number).padStart(2, "0")}
                        </span>
                        <span className="font-display text-[15px] font-semibold tracking-[-0.005em] text-[#0A0A0A] group-hover:underline">
                          {doc.title}
                        </span>
                        <span className="w-full pl-10 text-[13px] leading-relaxed text-[#7A8290] sm:min-w-0 sm:flex-1 sm:pl-0">
                          {doc.short}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>

        <div className="mt-12 rounded-xl border border-[#E7E7E3] bg-[#FAFAF8] p-5">
          <p className="font-mono text-[10.5px] uppercase tracking-[0.18em] text-[#9AA1B0]">
            Contact
          </p>
          <p className="mt-2 max-w-[70ch] text-[14px] leading-relaxed text-[#4B5563]">
            Legal:{" "}
            <a
              href={`mailto:${LEGAL_PROFILE.legalEmail}`}
              className="font-medium text-[#0A0A0A] underline underline-offset-2"
            >
              {LEGAL_PROFILE.legalEmail}
            </a>
            {" · "}Privacy:{" "}
            <a
              href={`mailto:${LEGAL_PROFILE.privacyEmail}`}
              className="font-medium text-[#0A0A0A] underline underline-offset-2"
            >
              {LEGAL_PROFILE.privacyEmail}
            </a>
            {" · "}Security:{" "}
            <a
              href={`mailto:${LEGAL_PROFILE.securityEmail}`}
              className="font-medium text-[#0A0A0A] underline underline-offset-2"
            >
              {LEGAL_PROFILE.securityEmail}
            </a>
          </p>
        </div>
      </div>
    </LegalShell>
  );
}
