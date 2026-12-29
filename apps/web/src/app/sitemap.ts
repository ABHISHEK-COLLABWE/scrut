import type { MetadataRoute } from "next";
import { LEGAL_LINKS, legalPath } from "@/lib/legal/links";
import { CONTENT_MODIFIED, absoluteUrl, legalModifiedIso } from "@/lib/seo";

/**
 * The crawlable surface: marketing pages, the demo report, the early access
 * list, the guides, the about page and the legal register. Dashboards, scan
 * reports and auth flows are excluded on purpose — they are per-person or
 * redirect to sign-in.
 *
 * `lastModified` comes from explicit copy dates, never the wall clock: a
 * timestamp that changes on every deploy teaches crawlers to distrust
 * `<lastmod>`.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const legalUpdated = legalModifiedIso();
  const legalDate = legalUpdated ? { lastModified: legalUpdated } : {};

  return [
    {
      url: absoluteUrl("/"),
      lastModified: CONTENT_MODIFIED,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: absoluteUrl("/product"),
      lastModified: CONTENT_MODIFIED,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: absoluteUrl("/scan/demo"),
      lastModified: CONTENT_MODIFIED,
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: absoluteUrl("/waitlist"),
      lastModified: CONTENT_MODIFIED,
      changeFrequency: "weekly",
      priority: 0.7,
    },
    {
      url: absoluteUrl("/guides"),
      lastModified: CONTENT_MODIFIED,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: absoluteUrl("/guides/vibe-coding-security"),
      lastModified: CONTENT_MODIFIED,
      changeFrequency: "monthly",
      priority: 0.9,
    },
    {
      url: absoluteUrl("/guides/supabase-security-checklist"),
      lastModified: CONTENT_MODIFIED,
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: absoluteUrl("/about"),
      lastModified: CONTENT_MODIFIED,
      changeFrequency: "monthly",
      priority: 0.6,
    },
    {
      url: absoluteUrl("/legal"),
      changeFrequency: "monthly",
      priority: 0.5,
      ...legalDate,
    },
    ...LEGAL_LINKS.map((doc) => ({
      url: absoluteUrl(legalPath(doc.slug)),
      changeFrequency: "yearly" as const,
      priority: 0.3,
      ...legalDate,
    })),
  ];
}
