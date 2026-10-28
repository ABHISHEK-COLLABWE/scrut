import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import JsonLd from "@/components/JsonLd";
import LegalShell from "@/components/LegalShell";
import { getLegalDocument } from "@/lib/legal/content";
import { LEGAL_LINKS } from "@/lib/legal/links";
import { LEGAL_PROFILE } from "@/lib/legal/profile";
import {
  OG_IMAGE,
  breadcrumbNode,
  graph,
  legalModifiedIso,
  webPageNode,
} from "@/lib/seo";

export function generateStaticParams() {
  return LEGAL_LINKS.map((doc) => ({ slug: doc.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const doc = getLegalDocument(slug);
  if (!doc) return { title: "Not found — Secura" };
  const title = `${doc.title} — Secura`;
  return {
    title,
    description: doc.short,
    alternates: { canonical: `/legal/${doc.slug}` },
    openGraph: {
      type: "article",
      siteName: "Secura",
      locale: "en_US",
      title,
      description: doc.short,
      url: `/legal/${doc.slug}`,
      images: [OG_IMAGE],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description: doc.short,
      images: [OG_IMAGE.url],
    },
  };
}

export default async function LegalDocumentPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const doc = getLegalDocument(slug);
  if (!doc) notFound();

  const modified = legalModifiedIso();

  return (
    <LegalShell>
      <JsonLd
        data={graph(
          webPageNode({
            path: `/legal/${doc.slug}`,
            name: `${doc.title} — Secura`,
            description: doc.short,
            dateModified: modified,
          }),
          breadcrumbNode([
            { name: "Home", path: "/" },
            { name: "Legal", path: "/legal" },
            { name: doc.title, path: `/legal/${doc.slug}` },
          ])
        )}
      />
      <article>
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/legal"
            className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-[#8A8A83] transition-colors hover:text-[#0A0A0A]"
          >
            Legal
          </Link>
          <span className="h-1 w-1 rounded-full bg-[#D5DAE5]" aria-hidden="true" />
          <span className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-[#8A8A83]">
            {String(doc.number).padStart(2, "0")} · {doc.tier}
          </span>
        </div>

        <h1 className="mt-4 max-w-[26ch] font-display text-[clamp(30px,4vw,42px)] font-semibold leading-[1.08] tracking-[-0.02em] text-[#0A0A0A]">
          {doc.title}
        </h1>
        <p className="mt-3 font-mono text-[11.5px] text-[#9AA1B0]">
          Last updated {LEGAL_PROFILE.updated}
        </p>
        <p className="mt-5 max-w-[70ch] text-[16px] leading-relaxed text-[#4B5563]">
          {doc.short}
        </p>

        {doc.body.intro?.map((paragraph) => (
          <p key={paragraph} className="mt-4 max-w-[70ch] text-[14.5px] leading-[1.75] text-[#4B5563]">
            {paragraph}
          </p>
        ))}

        {doc.body.sections.map((section, index) => (
          <section key={section.heading} className="mt-10 scroll-mt-24" id={`s-${index + 1}`}>
            <h2 className="flex items-baseline gap-3 font-display text-[19px] font-semibold tracking-[-0.01em] text-[#0A0A0A]">
              <span className="font-mono text-[11px] font-normal tracking-[0.16em] text-[#B0B7C3]">
                {String(index + 1).padStart(2, "0")}
              </span>
              {section.heading}
            </h2>

            {section.paragraphs?.map((paragraph) => (
              <p
                key={paragraph}
                className="mt-3 max-w-[70ch] text-[14.5px] leading-[1.75] text-[#4B5563]"
              >
                {paragraph}
              </p>
            ))}

            {section.bullets && (
              <ul className="mt-3 max-w-[70ch] space-y-2">
                {section.bullets.map((bullet) => (
                  <li
                    key={bullet}
                    className="flex gap-3 text-[14.5px] leading-[1.7] text-[#4B5563]"
                  >
                    <span
                      className="mt-[9px] h-1 w-1 shrink-0 rounded-full bg-[#B0B7C3]"
                      aria-hidden="true"
                    />
                    <span>{bullet}</span>
                  </li>
                ))}
              </ul>
            )}

            {section.table && (
              <div className="mt-4 overflow-x-auto rounded-lg border border-[#E7E7E3]">
                <table className="w-full min-w-[560px] border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="bg-[#FAFAF8]">
                      {section.table.head.map((cell) => (
                        <th
                          key={cell}
                          scope="col"
                          className="border-b border-[#E7E7E3] px-3 py-2 font-mono text-[10.5px] font-medium uppercase tracking-[0.1em] text-[#7A8290]"
                        >
                          {cell}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {section.table.rows.map((row) => (
                      <tr key={row.join("|")} className="align-top">
                        {row.map((cell, cellIndex) => (
                          <td
                            key={cellIndex}
                            className={`border-b border-[#EFEFEB] px-3 py-2 leading-relaxed last:border-r-0 ${
                              cellIndex === 0 ? "font-medium text-[#0A0A0A]" : "text-[#5A6070]"
                            }`}
                          >
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ))}

        <div className="mt-12 rounded-xl border border-[#E7E7E3] bg-[#FAFAF8] p-5">
          <p className="font-mono text-[10.5px] uppercase tracking-[0.18em] text-[#9AA1B0]">
            Contact
          </p>
          <p className="mt-2 max-w-[70ch] text-[14px] leading-relaxed text-[#4B5563]">
            {LEGAL_PROFILE.entity} · {LEGAL_PROFILE.jurisdiction}. Questions about
            this document:{" "}
            <a
              href={`mailto:${LEGAL_PROFILE.legalEmail}`}
              className="font-medium text-[#0A0A0A] underline underline-offset-2"
            >
              {LEGAL_PROFILE.legalEmail}
            </a>
            . Privacy requests:{" "}
            <a
              href={`mailto:${LEGAL_PROFILE.privacyEmail}`}
              className="font-medium text-[#0A0A0A] underline underline-offset-2"
            >
              {LEGAL_PROFILE.privacyEmail}
            </a>
            .
          </p>
        </div>

        <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-[12.5px] text-[#7A8290]">
          <Link href="/legal" className="underline underline-offset-2 hover:text-[#0A0A0A]">
            All legal documents
          </Link>
          <Link href="/" className="underline underline-offset-2 hover:text-[#0A0A0A]">
            Back to Secura
          </Link>
        </div>
      </article>
    </LegalShell>
  );
}
