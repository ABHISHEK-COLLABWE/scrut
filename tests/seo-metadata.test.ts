import { describe, it, expect } from "vitest";
import { readdir, readFile, stat } from "node:fs/promises";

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
      "src/app/about/page.tsx",
      "src/app/legal/page.tsx",
      "src/app/legal/[slug]/page.tsx",
      "src/app/waitlist/page.tsx",
      "src/app/guides/page.tsx",
      "src/app/guides/vibe-coding-security/page.tsx",
      "src/app/guides/supabase-security-checklist/page.tsx",
    ];
    for (const page of pages) {
      const text = await src(page);
      expect(text, page).toContain("pageMetadata(");
      // Every literal description must fit the ~160-character snippet budget
      // (home and the template-literal pages are covered by the schema test).
      const description = /const DESCRIPTION =\s*\n?\s*"([^"]+)"/.exec(text)?.[1];
      if (description) {
        expect(description.length, page).toBeGreaterThan(40);
        expect(description.length, page).toBeLessThanOrEqual(160);
      }
    }
  });

  it("keeps the canonical origin in one constant", async () => {
    const files = [
      "src/app/layout.tsx",
      "src/app/page.tsx",
      "src/app/product/page.tsx",
      "src/app/scan/demo/page.tsx",
      "src/app/about/page.tsx",
      "src/app/legal/page.tsx",
      "src/app/legal/[slug]/page.tsx",
      "src/app/waitlist/page.tsx",
      "src/app/sitemap.ts",
      "src/app/robots.ts",
      "src/app/llms.txt/route.ts",
      "src/app/guides/page.tsx",
      "src/app/guides/vibe-coding-security/page.tsx",
      "src/app/guides/supabase-security-checklist/page.tsx",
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
    expect(seo).toContain("alternates: { canonical }");
    // The home canonical keeps the trailing slash the sitemap and JSON-LD use.
    expect(seo).toContain('const canonical = path === "/" ? absoluteUrl("/") : path;');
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

  it("gives every indexable page a node graph, including the waitlist and about", async () => {
    for (const page of [
      "src/app/page.tsx",
      "src/app/product/page.tsx",
      "src/app/scan/demo/page.tsx",
      "src/app/about/page.tsx",
      "src/app/legal/page.tsx",
      "src/app/legal/[slug]/page.tsx",
      "src/app/waitlist/page.tsx",
      "src/app/guides/page.tsx",
      "src/app/guides/vibe-coding-security/page.tsx",
      "src/app/guides/supabase-security-checklist/page.tsx",
    ]) {
      expect(await src(page)).toContain("<JsonLd");
    }
  });

  it("defines the founder once and links it from the organization and /about", async () => {
    const seo = await src("src/lib/seo.ts");
    expect(seo).toContain('export function founderNode()');
    expect(seo).toContain('"@type": "Person"');
    expect(seo).toContain("founder: FOUNDER_REF");
    expect(seo).toContain('url: absoluteUrl("/icon-512.png")');
    const about = await src("src/app/about/page.tsx");
    expect(about).toContain("founderNode()");
    expect(about).toContain("organizationNode()");
    expect(about).toContain('type: "AboutPage"');
    expect(await exists("public/icon-512.png")).toBe(true);
    expect(await exists("public/apple-touch-icon.png")).toBe(true);
    expect(await exists("public/favicon.ico")).toBe(true);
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
    expect(route).toContain('absoluteUrl("/about")');
    expect(await exists("public/llms.txt")).toBe(false);
  });
});

describe("crawl surface", () => {
  it("lists /about in the sitemap with a stable lastModified", async () => {
    const sitemap = await src("src/app/sitemap.ts");
    expect(sitemap).toContain('absoluteUrl("/about")');
    expect(sitemap).toContain("CONTENT_MODIFIED");
    expect(sitemap).not.toContain("new Date()");
    const seo = await src("src/lib/seo.ts");
    expect(seo).toMatch(/CONTENT_MODIFIED = "\d{4}-\d{2}-\d{2}T/);
  });

  it("welcomes the answer-engine crawlers and keeps /landing-v2 out", async () => {
    const robots = await src("src/app/robots.ts");
    for (const bot of [
      "GPTBot",
      "OAI-SearchBot",
      "ChatGPT-User",
      "ClaudeBot",
      "Claude-User",
      "Claude-SearchBot",
      "PerplexityBot",
      "Perplexity-User",
      "Google-Extended",
      "Google-NotebookLM",
      "Applebot",
      "Bingbot",
      "DuckAssistBot",
      "meta-externalagent",
      "Amazonbot",
    ]) {
      expect(robots).toContain(`"${bot}"`);
    }
    expect(robots).toContain('"/landing-v2"');
  });

  it("ships an IndexNow key file and the post-deploy ping", async () => {
    const publicDir = new URL("../apps/web/public/", import.meta.url);
    const entries = await readdir(publicDir);
    const keys = entries.filter((name) => /^[a-f0-9]{32}\.txt$/.test(name));
    expect(keys).toHaveLength(1);
    const key = keys[0]!.replace(/\.txt$/, "");
    expect(await src(`public/${keys[0]}`)).toBe(key);
    const script = await readFile(new URL("../scripts/indexnow.mjs", import.meta.url), "utf8");
    expect(script).toContain("api.indexnow.org/indexnow");
    expect(script).toContain("keyLocation");
  });

  it("wires optional verification meta tags and privacy-friendly analytics", async () => {
    const layout = await src("src/app/layout.tsx");
    expect(layout).toContain("NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION");
    expect(layout).toContain("NEXT_PUBLIC_BING_SITE_VERIFICATION");
    expect(layout).toContain("msvalidate.01");
    expect(layout).toContain("<Analytics />");
    expect(layout).toContain("/icon-512.png");
    expect(layout).toContain("/apple-touch-icon.png");
  });

  it("does not leave the retired founding-beta promise on /waitlist", async () => {
    for (const file of [
      "src/app/waitlist/page.tsx",
      "src/components/waitlist/WaitlistHero.tsx",
      "src/components/waitlist/BetaPass.tsx",
      "src/components/waitlist/WaitlistForm.tsx",
    ]) {
      const text = await src(file);
      expect(text).not.toMatch(/founding beta/i);
      expect(text).not.toMatch(/founding price/i);
      expect(text).not.toMatch(/locked Pro price/i);
    }
    const smoke = await readFile(new URL("../scripts/smoke-prod.mjs", import.meta.url), "utf8");
    expect(smoke).toContain("Orpe early access");
    expect(smoke).toContain('path: "/about"');
  });
});

describe("FAQ copy", () => {
  it("claims the archive life the legal docs describe", async () => {
    const faq = await src("src/lib/faq.ts");
    expect(faq).toContain("deleted as soon as the scan finishes");
    expect(faq).not.toContain("length of the retention window");
  });

  it("quotes the yearly saving the same way llms.txt and the other pages do", async () => {
    const faq = await src("src/lib/faq.ts");
    expect(faq).toContain("PRO_YEARLY_SAVINGS_USD");
    expect(faq).toContain("(saves $${PRO_YEARLY_SAVINGS_USD})");
    expect(faq).not.toMatch(/months free/i);
  });
});

describe("content pages stay Clerk-free", () => {
  it("renders static auth links and drops the Clerk route wrappers", async () => {
    for (const page of [
      "src/app/about/page.tsx",
      "src/app/product/page.tsx",
      "src/app/guides/page.tsx",
      "src/app/guides/vibe-coding-security/page.tsx",
      "src/app/guides/supabase-security-checklist/page.tsx",
    ]) {
      expect(await src(page)).toContain("<SiteHeader staticAuth />");
    }
    expect(await src("src/components/LegalShell.tsx")).toContain(
      "<SiteHeader minimal staticAuth />"
    );
    expect(await exists("src/app/about/layout.tsx")).toBe(false);
    expect(await exists("src/app/product/layout.tsx")).toBe(false);
    expect(await exists("src/app/legal/layout.tsx")).toBe(false);
    expect(await exists("src/app/guides/layout.tsx")).toBe(false);
    expect(await exists("src/app/guides/vibe-coding-security/layout.tsx")).toBe(false);
    expect(await exists("src/app/guides/supabase-security-checklist/layout.tsx")).toBe(false);
    const header = await src("src/components/SiteHeader.tsx");
    expect(header).toContain("staticAuth");
    expect(header).toContain('href="/sign-in"');
    expect(header).toContain('href="/sign-up"');
  });
});

describe("guides", () => {
  const PILLAR = "src/app/guides/vibe-coding-security/page.tsx";
  const SUPABASE = "src/app/guides/supabase-security-checklist/page.tsx";
  const INDEX = "src/app/guides/page.tsx";

  it("shares one Article and HowTo helper built on the site entity ids", async () => {
    const seo = await src("src/lib/seo.ts");
    expect(seo).toContain("export function articleNode(");
    expect(seo).toContain('"@type": "Article"');
    expect(seo).toContain('"@type": "HowTo"');
    expect(seo).toContain('"@type": "HowToStep"');
    expect(seo).toContain("export const GUIDE_PUBLISHED");
    expect(seo).toContain("publisher: ORGANIZATION_REF");
    expect(seo).toMatch(/GUIDE_PUBLISHED = "\d{4}-\d{2}-\d{2}T/);
    // /product now uses the same helper instead of an inline HowTo block.
    const product = await src("src/app/product/page.tsx");
    expect(product).toContain("howToNode({");
    expect(product).not.toContain('"@type": "HowToStep"');
  });

  it("leads each guide with a 40–60 word direct answer under the H1", async () => {
    for (const page of [PILLAR, SUPABASE]) {
      const text = await src(page);
      const answer = /const ANSWER =\s*\n?\s*"([^"]+)"/.exec(text)?.[1] ?? "";
      const words = answer.trim().split(/\s+/).filter(Boolean);
      expect(words.length, page).toBeGreaterThanOrEqual(40);
      expect(words.length, page).toBeLessThanOrEqual(60);
      // GuideHero renders the answer paragraph directly after <h1>.
      expect(text).toContain("answer={ANSWER}");
      expect(await src("src/components/guides/GuideChrome.tsx")).toMatch(
        /<h1 className="guide-h1">\{title\}<\/h1>\s*<p className="guide-answer">\{answer\}<\/p>/
      );
    }
  });

  it("shows the byline and dates that match the schema", async () => {
    const chrome = await src("src/components/guides/GuideChrome.tsx");
    expect(chrome).toContain("<time dateTime={publishedIso}>");
    expect(chrome).toContain("<time dateTime={updatedIso}>");
    expect(chrome).toContain("Published");
    expect(chrome).toContain("Updated");
    for (const page of [PILLAR, SUPABASE]) {
      const text = await src(page);
      expect(text).toContain("publishedIso={GUIDE_PUBLISHED}");
      expect(text).toContain("updatedIso={CONTENT_MODIFIED}");
      expect(text).toContain("datePublished: GUIDE_PUBLISHED");
      expect(text).toContain("dateModified: CONTENT_MODIFIED");
      expect(text).toContain("articleNode({");
      expect(text).toContain("breadcrumbNode([");
      expect(text).toContain("{ name: \"Guides\", path: \"/guides\" }");
      expect(text).toContain("faqPageNode(FAQ, PATH)");
      // The visible FAQ and the FAQPage schema read the same array.
      expect(text).toContain("<GuideFaq items={FAQ} />");
      expect(text).toContain("<GuideToc");
      expect(text).toContain("<GuideCta");
    }
  });

  it("renders the Supabase HowTo steps from the same array as the schema", async () => {
    const text = await src(SUPABASE);
    expect(text).toContain("howToNode({");
    expect(text).toContain("steps: STEPS");
    expect(text).toContain("{STEPS.map((step) => (");
    expect(text).toMatch(/const STEPS = \[[\s\S]*?name: "Enable RLS and fix the grants"/);
    expect(text).toContain("security_invoker = true");
    expect(text).toContain("set local role authenticated");
    expect(text).toContain("storage.objects");
    expect(text).toContain("sb_publishable_");
    expect(text).toContain("sb_secret_");
  });

  it("links the guides to each other, the product pages and the free demo", async () => {
    const pillar = await src(PILLAR);
    for (const href of [
      'href="/guides/supabase-security-checklist"',
      'href="/product"',
      'href="/scan/demo"',
      "/sign-up",
    ]) {
      expect(pillar, href).toContain(href);
    }
    const supabase = await src(SUPABASE);
    for (const href of [
      'href="/guides/vibe-coding-security"',
      'href="/product"',
      'href="/scan/demo"',
    ]) {
      expect(supabase, href).toContain(href);
    }
    const index = await src(INDEX);
    expect(index).toContain('href: "/guides/vibe-coding-security"');
    expect(index).toContain('href: "/guides/supabase-security-checklist"');
    expect(index).toContain('type: "CollectionPage"');
  });

  it("publishes all three guide URLs in the sitemap, llms.txt and footer", async () => {
    const sitemap = await src("src/app/sitemap.ts");
    for (const path of [
      "/guides",
      "/guides/vibe-coding-security",
      "/guides/supabase-security-checklist",
    ]) {
      expect(sitemap, path).toContain(`absoluteUrl("${path}")`);
    }
    const llms = await src("src/app/llms.txt/route.ts");
    for (const path of [
      "/guides",
      "/guides/vibe-coding-security",
      "/guides/supabase-security-checklist",
    ]) {
      expect(llms, path).toContain(`absoluteUrl("${path}")`);
    }
    const footer = await src("src/components/SiteFooter.tsx");
    for (const path of [
      "/guides",
      "/guides/vibe-coding-security",
      "/guides/supabase-security-checklist",
    ]) {
      expect(footer, path).toContain(`href: "${path}"`);
    }
    const smoke = await readFile(new URL("../scripts/smoke-prod.mjs", import.meta.url), "utf8");
    for (const path of [
      "/guides",
      "/guides/vibe-coding-security",
      "/guides/supabase-security-checklist",
    ]) {
      expect(smoke, path).toContain(`path: "${path}"`);
    }
  });
});

describe("first impression and dead ends", () => {
  it("leads with the vulnerable-vibe-coded-apps promise", async () => {
    const hero = (await src("src/components/landing/LandingHero.tsx")).replace(/\s+/g, " ");
    expect(hero).toContain("Vibe-coded apps are vulnerable.");
    expect(hero).toContain("We make sure yours isn’t.");
  });

  it("puts an answer-first description of the real inputs under the home H1", async () => {
    const hero = (await src("src/components/landing/LandingHero.tsx")).replace(/\s+/g, " ");
    expect(hero).toContain("a zip, a single file or a live URL");
    expect(hero).toContain("evidence and a fix for every finding");
    expect(hero).not.toContain("Point Orpe at your repo");
  });

  it("serves a branded 404 with links back into the site and noindex", async () => {
    const notFound = await src("src/app/not-found.tsx");
    expect(notFound).toContain("robots: { index: false, follow: true }");
    expect(notFound).toContain('href="/product"');
    expect(notFound).toContain('href="/scan/demo"');
  });
});
