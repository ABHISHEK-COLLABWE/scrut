import type { LegalMeta, LegalSlug } from "./types";

/**
 * The legal registry — numbering, titles and blurbs only.
 *
 * The footer and the /legal index read this, never the document bodies: the
 * marketing pages should not carry every policy's prose in their payload.
 */
export const LEGAL_LINKS: (LegalMeta & { slug: LegalSlug })[] = [
  {
    number: 1,
    slug: "privacy",
    title: "Privacy Policy",
    short: "What we collect, why, who processes it, and how to exercise your rights.",
    tier: "Essential",
  },
  {
    number: 2,
    slug: "terms",
    title: "Terms of Service",
    short: "The agreement for using RepoRadar, including liability and dispute terms.",
    tier: "Essential",
  },
  {
    number: 3,
    slug: "ai-security-disclaimer",
    title: "AI Security Disclaimer",
    short: "AI findings are probabilistic; a clean scan is not proof of security.",
    tier: "Essential",
  },
  {
    number: 4,
    slug: "source-code-upload-policy",
    title: "Source Code & Upload Data Policy",
    short: "How uploaded archives and code are processed, stored, accessed and deleted.",
    tier: "Essential",
  },
  {
    number: 5,
    slug: "acceptable-use",
    title: "Acceptable Use Policy",
    short: "Scan only what you are authorised to scan. No abuse, malware or attacks.",
    tier: "Essential",
  },
  {
    number: 6,
    slug: "cookies",
    title: "Cookie Policy",
    short: "The cookies RepoRadar sets, what they do, and how to control them.",
    tier: "High",
  },
  {
    number: 7,
    slug: "refund-cancellation",
    title: "Refund & Cancellation Policy",
    short: "Cancelling Pro, renewal timing, refunds and failed payments.",
    tier: "High",
  },
  {
    number: 8,
    slug: "subscription-billing",
    title: "Subscription & Billing Terms",
    short: "Plan limits, the $5 monthly and $55 annual Pro plans, renewals and price changes.",
    tier: "High",
  },
  {
    number: 9,
    slug: "data-retention-deletion",
    title: "Data Retention & Deletion Policy",
    short: "How long code, reports, logs and backups are kept, and deletion timelines.",
    tier: "High",
  },
  {
    number: 10,
    slug: "ai-processing",
    title: "Third-Party AI Processing Disclosure",
    short: "Which AI services see your code, what they receive, and their retention.",
    tier: "High",
  },
  {
    number: 11,
    slug: "security-disclosure",
    title: "Security Disclosure Policy",
    short: "How to report a vulnerability in RepoRadar, and the testing boundaries.",
    tier: "High",
  },
  {
    number: 12,
    slug: "copyright-ip",
    title: "Copyright & Intellectual Property Policy",
    short: "Who owns your code, the reports, the platform and the brand.",
    tier: "Medium",
  },
  {
    number: 13,
    slug: "service-availability-support",
    title: "Service Availability & Support Policy",
    short: "Maintenance, dependencies, support channels and uptime expectations.",
    tier: "Medium",
  },
  {
    number: 14,
    slug: "dpa",
    title: "Enterprise Data Processing Agreement",
    short: "Controller/processor terms for business customers, available on request.",
    tier: "Conditional",
  },
  {
    number: 15,
    slug: "subprocessors",
    title: "Subprocessor List",
    short: "The vendors that host, authenticate, bill and analyse for RepoRadar.",
    tier: "Conditional",
  },
  {
    number: 16,
    slug: "sla",
    title: "Enterprise Service Level Agreement",
    short: "Uptime and response commitments for customers on a signed SLA.",
    tier: "Conditional",
  },
];

export const LEGAL_LINK_BY_SLUG = new Map(
  LEGAL_LINKS.map((doc) => [doc.slug, doc] as const)
);

export const legalPath = (slug: LegalSlug) => `/legal/${slug}`;
