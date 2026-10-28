import type { MetadataRoute } from "next";
import { LEGAL_LINKS, legalPath } from "@/lib/legal/links";
import { absoluteUrl, legalModifiedIso } from "@/lib/seo";

/**
 * The crawlable surface: marketing pages, the demo report, the waitlist and
 * the legal register. Dashboards, scan reports and auth flows are excluded on
 * purpose — they are per-person or redirect to sign-in.
 */
export default function sitemap(): MetadataRoute.Sitemap {
  const legalUpdated = legalModifiedIso();
  const legalDate = legalUpdated ? { lastModified: legalUpdated } : {};

  return [
    {
      url: absoluteUrl("/"),
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: absoluteUrl("/product"),
      changeFrequency: "monthly",
      priority: 0.8,
    },
    {
      url: absoluteUrl("/scan/demo"),
      changeFrequency: "monthly",
      priority: 0.7,
    },
    {
      url: absoluteUrl("/waitlist"),
      changeFrequency: "weekly",
      priority: 0.8,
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
