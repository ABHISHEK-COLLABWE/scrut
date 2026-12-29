import type { Metadata } from "next";
import { LEGAL_PROFILE } from "@/lib/legal/profile";
import { yearlyPlanAvailable } from "@/lib/billing";
import {
  PRO_MONTHLY_USD,
  PRO_SCANS_PER_MONTH,
  PRO_YEARLY_SAVINGS_USD,
  PRO_YEARLY_USD,
} from "@/lib/pricing";

/**
 * Canonical origin and the JSON-LD entity graph.
 *
 * Search engines and answer engines both need absolute URLs, one stable
 * description of the product, and pages that reference the same entities
 * instead of re-declaring them. The graph describes Orpe once here; every
 * crawlable page contributes its own WebPage and Breadcrumb and points back
 * at the same Organization / WebSite / SoftwareApplication nodes.
 */

/**
 * The one origin every canonical, sitemap entry and JSON-LD `@id` is built
 * from. It is env-overridable so pointing the product at a real domain is a
 * deploy setting, not a code change — but the fallback must be a host that
 * actually resolves, because a canonical pointing at a dead deployment takes
 * the whole page out of the index.
 */
const FALLBACK_SITE_URL = "https://orpe.xyz";

export const SITE_URL = (
  process.env.NEXT_PUBLIC_SITE_URL || FALLBACK_SITE_URL
).replace(/\/+$/, "");
/** Last substantive copy change across the public marketing pages (UTC). */
export const CONTENT_MODIFIED = "2026-12-29T00:00:00.000Z";
/** First publication date of the guides (UTC). */
export const GUIDE_PUBLISHED = "2026-12-29T00:00:00.000Z";
export const SITE_NAME = "Orpe";
export const SITE_TITLE = "Orpe — security review for vibe-coded apps";
export const SITE_DESCRIPTION =
  "Upload your AI-built project. Deterministic scanners and an AI red team find what the code generator left open — evidence and a fix for every finding.";
export const SUPPORT_EMAIL = LEGAL_PROFILE.supportEmail;
export const SECURITY_EMAIL = LEGAL_PROFILE.securityEmail;
export const PRIVACY_EMAIL = LEGAL_PROFILE.privacyEmail;

export const absoluteUrl = (path = "/") => {
  const url = new URL(path, `${SITE_URL}/`);
  // Next's metadata resolver renders the home URL as the bare origin
  // (`https://orpe.xyz`), so the sitemap, JSON-LD, breadcrumbs and llms.txt
  // spell it the same way instead of disagreeing over a trailing slash.
  return url.pathname === "/" && !url.search && !url.hash
    ? SITE_URL
    : url.toString();
};

/**
 * The one social card the site uses, composed from the landing hero.
 *
 * JPEG, not the WebP the page itself would prefer: X, LinkedIn, Slack and
 * iMessage all refuse WebP for unfurls, so a WebP card renders as a bare link
 * everywhere it matters. The 98 KB JPEG is the price of the preview appearing.
 */
export const OG_IMAGE = {
  url: "/og.jpg",
  type: "image/jpeg",
  width: 1200,
  height: 630,
  alt: "Orpe — Vibe-coded apps are vulnerable. We make sure yours isn’t.",
};

/**
 * The metadata every public page shares: one canonical, one social card, and
 * the same OG/Twitter block everywhere.
 *
 * Written once because the pages had drifted — /waitlist was missing
 * `og:locale` and hardcoded absolute URLs, which is what happens when six
 * files each retype the same six fields.
 */
export function pageMetadata({
  path,
  title,
  description,
  openGraphType = "website",
}: {
  path: string;
  title: string;
  description: string;
  openGraphType?: "website" | "article";
}): Metadata {
  // Next resolves a relative "/" against metadataBase to the bare origin;
  // pass the explicit home URL so canonical and og:url match the sitemap and
  // JSON-LD spelling (`https://orpe.xyz`) rather than relying on that quirk.
  const canonical = path === "/" ? absoluteUrl("/") : path;
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      type: openGraphType,
      siteName: SITE_NAME,
      locale: "en_US",
      title,
      description,
      url: canonical,
      images: [OG_IMAGE],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [OG_IMAGE.url],
    },
  };
}

const ORGANIZATION_ID = `${SITE_URL}/#organization`;
const WEBSITE_ID = `${SITE_URL}/#website`;
const APPLICATION_ID = `${SITE_URL}/#app`;
const FOUNDER_ID = `${SITE_URL}/about#founder`;

export const ORGANIZATION_REF = { "@id": ORGANIZATION_ID } as const;
export const WEBSITE_REF = { "@id": WEBSITE_ID } as const;
export const APPLICATION_REF = { "@id": APPLICATION_ID } as const;
export const FOUNDER_REF = { "@id": FOUNDER_ID } as const;

/** The person behind Orpe — one definition, linked from the graph and /about. */
export const FOUNDER = {
  name: "Abhishek Choudhary",
  github: "https://github.com/ABHISHEK-COLLABWE",
} as const;

type Node = Record<string, unknown>;

export function founderNode(): Node {
  return {
    "@type": "Person",
    "@id": FOUNDER_ID,
    name: FOUNDER.name,
    url: absoluteUrl("/about"),
    jobTitle: "Founder",
    worksFor: ORGANIZATION_REF,
    sameAs: [FOUNDER.github],
  };
}

export function organizationNode(): Node {
  return {
    "@type": "Organization",
    "@id": ORGANIZATION_ID,
    name: SITE_NAME,
    url: absoluteUrl("/"),
    logo: {
      "@type": "ImageObject",
      url: absoluteUrl("/icon-512.png"),
      width: 512,
      height: 512,
    },
    description: SITE_DESCRIPTION,
    founder: FOUNDER_REF,
    // `sameAs` stays empty until there is a public profile to point at: a
    // 404 in the entity graph is a worse signal than no profile at all.
    contactPoint: [
      {
        "@type": "ContactPoint",
        contactType: "customer support",
        email: SUPPORT_EMAIL,
        availableLanguage: "English",
      },
      {
        "@type": "ContactPoint",
        contactType: "security",
        email: SECURITY_EMAIL,
        availableLanguage: "English",
      },
    ],
  };
}

export function websiteNode(): Node {
  return {
    "@type": "WebSite",
    "@id": WEBSITE_ID,
    url: absoluteUrl("/"),
    name: SITE_NAME,
    description: SITE_DESCRIPTION,
    inLanguage: "en",
    publisher: ORGANIZATION_REF,
  };
}

export function softwareApplicationNode(): Node {
  return {
    "@type": "SoftwareApplication",
    "@id": APPLICATION_ID,
    name: SITE_NAME,
    url: absoluteUrl("/"),
    description: SITE_DESCRIPTION,
    applicationCategory: "SecurityApplication",
    applicationSubCategory: "Web application security scanner",
    operatingSystem: "Web",
    inLanguage: "en",
    isAccessibleForFree: false,
    screenshot: absoluteUrl("/dashboard-live.webp"),
    featureList: [
      "Secret scanning, static analysis and dependency audit in one pass",
      "36 built-in checks (secrets, SAST and malicious code) plus dependency advisories",
      "Evidence and a copyable fix prompt for every finding",
      "Upload a project archive or scan a deployed URL",
    ],
    offers: [
      {
        "@type": "Offer",
        name: "Pro — monthly",
        price: PRO_MONTHLY_USD,
        priceCurrency: "USD",
        description: `${PRO_SCANS_PER_MONTH} scans a month — repo, file or live URL — billed monthly. Cancel any time.`,
        priceSpecification: {
          "@type": "UnitPriceSpecification",
          price: PRO_MONTHLY_USD,
          priceCurrency: "USD",
          billingDuration: "P1M",
        },
      },
      // The annual product id is read at build time, like the pricing toggle:
      // until it exists, an annual Offer here would advertise a plan checkout
      // cannot start.
      ...(yearlyPlanAvailable()
        ? [
            {
              "@type": "Offer" as const,
              name: "Pro — annual",
              price: PRO_YEARLY_USD,
              priceCurrency: "USD",
              description: `${PRO_SCANS_PER_MONTH} scans a month — repo, file or live URL — billed yearly. Saves $${PRO_YEARLY_SAVINGS_USD} against monthly. Cancel any time.`,
              priceSpecification: {
                "@type": "UnitPriceSpecification" as const,
                price: PRO_YEARLY_USD,
                priceCurrency: "USD",
                billingDuration: "P1Y",
              },
            },
          ]
        : []),
    ],
    publisher: ORGANIZATION_REF,
  };
}

/** `@id` prefix for a page's fragment nodes; root keeps the conventional `/`. */
const pageIdBase = (path: string) =>
  path === "/" ? `${SITE_URL}/` : absoluteUrl(path);

export function webPageNode({
  path,
  name,
  description,
  type = "WebPage",
  aboutApplication = false,
  dateModified,
}: {
  path: string;
  name: string;
  description: string;
  type?: "WebPage" | "CollectionPage" | "AboutPage";
  aboutApplication?: boolean;
  dateModified?: string;
}): Node {
  return {
    "@type": type,
    "@id": `${pageIdBase(path)}#webpage`,
    url: absoluteUrl(path),
    name,
    description,
    inLanguage: "en",
    isPartOf: WEBSITE_REF,
    ...(aboutApplication ? { about: APPLICATION_REF } : {}),
    ...(dateModified ? { dateModified } : {}),
  };
}

export function breadcrumbNode(
  items: { name: string; path: string }[]
): Node {
  return {
    "@type": "BreadcrumbList",
    "@id": `${pageIdBase(items[items.length - 1]?.path ?? "/")}#breadcrumb`,
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: absoluteUrl(item.path),
    })),
  };
}

/**
 * An Article node for the guides. It points at the same Person, Organization
 * and WebPage ids as the rest of the graph, so a crawler resolves the author
 * and publisher instead of reading an orphaned byline.
 */
export function articleNode({
  path,
  headline,
  description,
  datePublished = GUIDE_PUBLISHED,
  dateModified = CONTENT_MODIFIED,
  articleSection,
}: {
  path: string;
  headline: string;
  description: string;
  datePublished?: string;
  dateModified?: string;
  articleSection?: string;
}): Node {
  return {
    "@type": "Article",
    "@id": `${pageIdBase(path)}#article`,
    headline,
    description,
    inLanguage: "en",
    datePublished,
    dateModified,
    author: {
      "@type": "Person",
      "@id": FOUNDER_ID,
      name: FOUNDER.name,
      url: absoluteUrl("/about"),
    },
    publisher: ORGANIZATION_REF,
    image: {
      "@type": "ImageObject",
      url: absoluteUrl(OG_IMAGE.url),
      width: OG_IMAGE.width,
      height: OG_IMAGE.height,
      caption: OG_IMAGE.alt,
    },
    mainEntityOfPage: { "@id": `${pageIdBase(path)}#webpage` },
    isPartOf: WEBSITE_REF,
    ...(articleSection ? { articleSection } : {}),
  };
}

/** A HowTo whose visible step list is rendered from the same array. */
export function howToNode({
  path,
  name,
  description,
  steps,
}: {
  path: string;
  name: string;
  description: string;
  steps: { name: string; text: string }[];
}): Node {
  return {
    "@type": "HowTo",
    "@id": `${pageIdBase(path)}#howto`,
    name,
    description,
    step: steps.map((step, index) => ({
      "@type": "HowToStep",
      position: index + 1,
      name: step.name,
      text: step.text,
    })),
  };
}

export function faqPageNode(
  items: { q: string; a: string }[],
  path = "/"
): Node {
  return {
    "@type": "FAQPage",
    "@id": `${pageIdBase(path)}#faq`,
    mainEntity: items.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };
}

export function graph(...nodes: Node[]): Node {
  return { "@context": "https://schema.org", "@graph": nodes };
}

/** The legal documents are all revised together; ISO form for schema.org. */
export function legalModifiedIso(): string | undefined {
  const date = new Date(LEGAL_PROFILE.updated);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}
