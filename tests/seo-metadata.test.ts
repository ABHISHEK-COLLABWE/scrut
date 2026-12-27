import { describe, it, expect } from "vitest";
import { readFile, stat } from "node:fs/promises";

/**
 * SEO/AEO/GEO is a growth channel here, and every piece of it fails quietly:
 * a WebP social card still deploys, a page without `og:locale` still renders,
 * and a hand-written llms.txt keeps serving last month's price. These pin the
 * invariants that actually decide whether a crawler or an answer engine can
 * read the site.
 */
function path(rel: string) {
  return new URL(`../apps/web/${rel}`, import.meta.url);
}

async function src(rel: string) {
  return readFile(path(rel), "utf8");
}

async function exists(rel: string) {
  try {
    await stat(path(rel));
    return true;
  } catch {
    return false;
  }
}

describe("social card", () => {
  it("is a JPEG, because X, LinkedIn and Slack do not unfurl WebP", async () => {
    const seo = await src("src/lib/seo.ts");
    expect(seo).toContain('url: "/og.jpg"');
    expect(seo).toContain('type: "image/jpeg"');
    expect(await exists("public/og.jpg")).toBe(true);
    expect(await exists("public/og.webp")).toBe(false);
  });
});

describe("per-page metadata", () => {
  it("routes every public page through the one helper", async () => {
    const pages = [
      "src/app/page.tsx",
      "src/app/product/page.tsx",
      "src/app/scan/demo/page.tsx",
      "src/app/legal/page.tsx",
      "src/app/legal/[slug]/page.tsx",
      "src/app/waitlist/page.tsx",
    ];
    for (const page of pages) {
      expect(await src(page)).toContain("pageMetadata(");
    }
  });

  it("keeps the canonical origin in one constant", async () => {
    const files = [
      "src/app/layout.tsx",
      "src/app/page.tsx",
      "src/app/product/page.tsx",
      "src/app/scan/demo/page.tsx",
      "src/app/legal/page.tsx",
      "src/app/legal/[slug]/page.tsx",
      "src/app/waitlist/page.tsx",
      "src/app/sitemap.ts",
      "src/app/robots.ts",
      "src/app/llms.txt/route.ts",
    ];
    for (const file of files) {
      expect(await src(file)).not.toContain("https://securoapp.vercel.app");
    }
    expect(await src("src/lib/seo.ts")).toContain('const FALLBACK_SITE_URL = "https://orpe.xyz"');
  });

  it("emits the OG block the social crawlers need on every page", async () => {
    const seo = await src("src/lib/seo.ts");
    // siteName and locale were the fields the hand-retyped pages dropped.
    expect(seo).toContain("siteName: SITE_NAME");
    expect(seo).toContain('locale: "en_US"');
    expect(seo).toContain("alternates: { canonical: path }");
  });
});

describe("structured data", () => {
  it("prices the offers as numbers, not strings", async () => {
    const seo = await src("src/lib/seo.ts");
    // There is no free plan; the demo is the free showcase. The app itself is
    // not advertised as accessible for free.
    expect(seo).toContain("isAccessibleForFree: false");
    expect(seo).not.toContain('name: "Free"');
    expect(seo).toContain("price: PRO_MONTHLY_USD");
    expect(seo).not.toContain("String(PRO_MONTHLY_USD)");
    expect(seo).not.toContain("String(PRO_YEARLY_USD)");
  });

  it("gives every indexable page a node graph, including the waitlist", async () => {
    for (const page of [
      "src/app/page.tsx",
      "src/app/product/page.tsx",
      "src/app/scan/demo/page.tsx",
      "src/app/legal/page.tsx",
      "src/app/legal/[slug]/page.tsx",
      "src/app/waitlist/page.tsx",
    ]) {
      expect(await src(page)).toContain("<JsonLd");
    }
  });

  it("keeps the private surfaces out of the index", async () => {
    for (const page of [
      "src/app/dashboard/page.tsx",
      "src/app/dashboard-preview/page.tsx",
      "src/app/graph-preview/page.tsx",
      "src/app/scan/[id]/page.tsx",
      "src/app/sign-in/[[...sign-in]]/page.tsx",
      "src/app/sign-up/[[...sign-up]]/page.tsx",
    ]) {
      expect(await src(page)).toContain("robots: { index: false, follow: false }");
    }
  });
});

describe("llms.txt", () => {
  it("is generated from the pricing and legal modules", async () => {
    const route = await src("src/app/llms.txt/route.ts");
    expect(route).toContain('export const dynamic = "force-static"');
    expect(route).toContain("PRO_MONTHLY_USD");
    expect(route).toContain("PRO_YEARLY_USD");
    expect(route).toContain("LEGAL_LINKS");
    expect(await exists("public/llms.txt")).toBe(false);
  });
});

describe("FAQ copy", () => {
  it("claims the archive life the legal docs describe", async () => {
    const faq = await src("src/lib/faq.ts");
    expect(faq).toContain("deleted as soon as the scan finishes");
    expect(faq).not.toContain("length of the retention window");
  });
});
