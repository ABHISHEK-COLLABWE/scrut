import type { Metadata } from "next";
import Link from "next/link";
import JsonLd from "@/components/JsonLd";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";
import {
  GuideBreadcrumbs,
  formatGuideDate,
} from "@/components/guides/GuideChrome";
import {
  CONTENT_MODIFIED,
  FOUNDER,
  GUIDE_PUBLISHED,
  breadcrumbNode,
  founderNode,
  graph,
  organizationNode,
  pageMetadata,
  webPageNode,
  websiteNode,
} from "@/lib/seo";

/**
 * /guides — the index for the editorial guides. Two server-rendered cards that
 * link to the pillar guide and its Supabase child, with the same visible dates
 * the guides themselves carry. Keeps breadcrumbs resolvable and gives crawlers
 * a hub that links every guide.
 */

const PATH = "/guides";
const TITLE = "Guides — security for vibe-coded apps | Orpe";
const DESCRIPTION =
  "Practical guides for shipping AI-built apps safely: the vibe coding security pillar and a step-by-step Supabase RLS and API key checklist.";

export const metadata: Metadata = pageMetadata({
  path: PATH,
  title: TITLE,
  description: DESCRIPTION,
});

const GUIDES = [
  {
    href: "/guides/vibe-coding-security",
    kicker: "Pillar guide",
    title: "Vibe coding security: how to secure an app built with AI",
    description:
      "Why AI-generated apps get breached, the pre-launch checklist that catches the common failures, and where a security scan fits in your workflow.",
    topics: ["Secrets", "Access control", "Dependencies", "Pre-launch checklist"],
  },
  {
    href: "/guides/supabase-security-checklist",
    kicker: "Checklist",
    title: "Supabase security checklist: RLS, API keys and storage",
    description:
      "The SQL to enable RLS and per-operation policies, secure views, security definer functions and storage buckets, rotate exposed keys and test it all as anon and authenticated users.",
    topics: ["Row Level Security", "API keys", "Storage", "Testing"],
  },
];

const GRAPH = graph(
  organizationNode(),
  founderNode(),
  websiteNode(),
  webPageNode({
    path: PATH,
    name: TITLE,
    description: DESCRIPTION,
    type: "CollectionPage",
    dateModified: CONTENT_MODIFIED,
  }),
  breadcrumbNode([
    { name: "Home", path: "/" },
    { name: "Guides", path: PATH },
  ])
);

export default function GuidesIndexPage() {
  return (
    <main className="landing min-h-screen">
      <JsonLd data={GRAPH} />
      <SiteHeader staticAuth />

      <header className="guide-hero guide-hero--index">
        <div className="guide-container">
          <GuideBreadcrumbs
            items={[
              { name: "Home", href: "/" },
              { name: "Guides" },
            ]}
          />
          <p className="guide-eyebrow guide-hero-eyebrow">Guides</p>
          <h1 className="guide-h1">Guides for shipping AI-built apps safely</h1>
          <p className="guide-answer">
            Practical, source-grounded guides for reviewing apps built with AI
            coding tools: the failure modes that show up most often, the checks
            to run before launch, and the SQL to lock down Supabase.
          </p>
          <p className="guide-byline">
            By <Link href="/about">{FOUNDER.name}</Link>, founder of Orpe
            <span className="guide-byline-sep" aria-hidden="true">
              ·
            </span>
            Updated{" "}
            <time dateTime={CONTENT_MODIFIED}>
              {formatGuideDate(CONTENT_MODIFIED)}
            </time>
          </p>
        </div>
      </header>

      <section aria-label="All guides" className="guide-index-section">
        <div className="guide-container">
          <div className="guide-index-grid">
            {GUIDES.map((guide) => (
              <article key={guide.href} className="guide-card">
                <p className="guide-eyebrow">{guide.kicker}</p>
                <h2 className="guide-card-title">
                  <Link href={guide.href}>{guide.title}</Link>
                </h2>
                <p className="guide-card-copy">{guide.description}</p>
                <ul className="guide-card-topics" aria-label="Topics">
                  {guide.topics.map((topic) => (
                    <li key={topic}>{topic}</li>
                  ))}
                </ul>
                <p className="guide-card-meta">
                  Published{" "}
                  <time dateTime={GUIDE_PUBLISHED}>
                    {formatGuideDate(GUIDE_PUBLISHED)}
                  </time>
                  <span className="guide-byline-sep" aria-hidden="true">
                    ·
                  </span>
                  Updated{" "}
                  <time dateTime={CONTENT_MODIFIED}>
                    {formatGuideDate(CONTENT_MODIFIED)}
                  </time>
                </p>
                <span className="guide-card-link">
                  Read the guide <span aria-hidden="true">→</span>
                </span>
              </article>
            ))}
          </div>

          <div className="guide-index-note">
            <h2>How these guides are written</h2>
            <p>
              Every claim is checkable: prices and limits come from the same
              modules the product reads, SQL follows the Supabase documentation,
              and the author line is the real founder. Each guide shows when it
              was published and last updated. For a hands-on look at what a scan
              reports, open the <Link href="/scan/demo">live demo report</Link> or
              see <Link href="/product">how Orpe works</Link>.
            </p>
          </div>
        </div>
      </section>

      <SiteFooter />
    </main>
  );
}
