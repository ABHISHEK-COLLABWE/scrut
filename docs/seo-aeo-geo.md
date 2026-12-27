# SEO, AEO & GEO guide — getting Orpe found by Google and AI bots

Audit date: 2026-12-27 · Site audited: `https://orpe.xyz` (commit `45e5e47`)

This is the operating guide for making Orpe visible in:

- **SEO** — classic Google/Bing search results (clicks to `orpe.xyz`)
- **AEO** — Answer Engine Optimization: being the answer in AI Overviews, ChatGPT, Perplexity, Copilot, Claude, Gemini
- **GEO** — Generative Engine Optimization: being *cited / recommended* when an LLM answers a buying or how-to question, including prompts where nobody clicks

The three share one foundation (**crawlable, indexable, well-structured HTML + a clear entity + trustworthy content**) and diverge at the tactics layer. Do the technical setup once, then spend most of your effort on content and off-site corroboration.

---

## 0. TL;DR — what to do first

| Order | Action | Effort | Impact |
| --- | --- | --- | --- |
| 1 | Verify `orpe.xyz` in **Google Search Console** + submit `sitemap.xml` | 10 min | High — without GSC you're blind |
| 2 | Verify in **Bing Webmaster Tools** (import from GSC) + submit sitemap. Bing feeds Copilot & ChatGPT search discovery | 10 min | High |
| 3 | Set up **IndexNow** (key file + ping on deploy) | 30 min | Medium-high for Bing/Copilot |
| 4 | Fix **thin crawlable content**: `/scan/demo` has ~67 words of HTML, `/waitlist` ~112, `/product` ~227. Add server-rendered copy | 1–2 h | High |
| 5 | Set up `@orpe.xyz` **email forwarding** (MX) — `support@` currently bounces, which breaks `contactPoint` schema and trust | 20 min | Medium-high (trust) |
| 6 | Add **analytics** (none installed today) with AI-referrer tracking | 30 min | High for measurement |
| 7 | Publish the first **content cluster**: 1 pillar guide + 2 stack checklists + 1 comparison | 1–2 weeks | Highest long-term |
| 8 | Build **entity consistency** off-site: X, LinkedIn, GitHub, Product Hunt, G2/Capterra, directories → populate `sameAs` | Ongoing | High for GEO |

---

## 1. How the three disciplines differ

| | SEO | AEO | GEO |
| --- | --- | --- | --- |
| **Goal** | Rank in blue links | Be the extracted answer / featured snippet / AI Overview | Be cited or recommended inside an LLM answer |
| **What wins** | Crawlability, backlinks, intent match, Core Web Vitals, freshness | Question-shaped headings, 40–60-word direct answers, tables, FAQ schema, facts in HTML | Entity clarity, third-party corroboration, original data, consistent facts, Bing/AI-crawler access |
| **Where it shows up** | google.com, bing.com | Google AI Overviews / AI Mode, Bing Copilot, featured snippets | ChatGPT, Perplexity, Claude, Gemini, Copilot answers (often zero-click) |
| **Main lever for Orpe** | Content cluster + backlinks | Answer-first formatting + visible FAQ | Directories, reviews, comparisons, original scan-data report |

Key 2026 realities to plan around:

- **Google AI Overviews / AI Mode read the normal Google index.** You do not need a special file; you need pages that rank and contain extractable, direct answers. `Google-Extended` controls Gemini training/grounding, not AI Overviews — keep it allowed (you already do).
- **Bing matters more than its market share.** Microsoft Copilot uses it, and ChatGPT search draws on multiple indexes including Bing's. Being indexed in Bing is a GEO prerequisite.
- **`llms.txt` is an emerging convention, not a ranking factor.** Google has said it does not use it for Search. Keep it (it is cheap and some agents read it), but never treat it as a substitute for crawlable HTML.
- **AI crawlers execute little or no JavaScript.** If the facts are only rendered client-side, LLMs cannot read them. Orpe's home/product/legal pages are server-rendered — good. The demo page is the exception (see §4.2).
- **FAQ and HowTo rich results are mostly gone from Google SERPs** (FAQ limited to authoritative gov/health sites; HowTo retired). Keep the schema anyway — it still helps Bing, AI parsers, and entity understanding — but don't expect stars/snippets from it.
- **Fake rating / review markup is a penalty risk.** Do not add `aggregateRating` until real reviews exist on a platform (G2, Product Hunt, etc.) and even then only under Google's review-snippet rules.

---

## 2. Audit of the live site (what is already done)

Checked live on `https://orpe.xyz`:

| Area | Status | Evidence |
| --- | --- | --- |
| Canonical host | ✅ | `www.orpe.xyz` → 308 → `https://orpe.xyz/`; `orpe.xyz` 200 |
| Titles & descriptions | ✅ | Every public page has a unique `<title>` and description |
| Canonical tags | ✅ | Self-referencing `rel=canonical` on all public pages, absolute URLs from `SITE_URL` |
| Indexability | ✅ | Public pages `index, follow`; `/landing-v2`, `/dashboard*`, `/graph-preview`, `/scan/[id]`, `/sign-in`, `/sign-up` are `noindex` or disallowed |
| robots.txt | ✅ | Allows all + explicit AI bot group (GPTBot, OAI-SearchBot, ChatGPT-User, ClaudeBot, Claude-SearchBot, PerplexityBot, Google-Extended, Applebot-Extended, CCBot, Bingbot); blocks `/api/`, dashboards, auth |
| sitemap.xml | ✅ | 21 URLs, generated; legal pages carry `lastmod` |
| llms.txt | ✅ | Generated from the same pricing/legal modules as the UI; accurate prices, limits, contact, canonical note |
| JSON-LD graph | ✅ | Home: `Organization`, `WebSite`, `SoftwareApplication` (both Offers: $25/mo, $250/yr), `WebPage`, `FAQPage` (5 questions, matching visible FAQ). `/product`: `WebPage`, `BreadcrumbList`, `HowTo`. Others: `WebPage`/`CollectionPage` + `BreadcrumbList` |
| Open Graph / Twitter | ✅ | 1200×630 `og.jpg`, `summary_large_image`, alt text, `og:url` on canonical host |
| Mobile / CWV basics | ✅ (needs field data) | Responsive, self-hosted fonts with `display: swap`, lazy chat widget, video posters |
| Caching | ✅ | Immutable for versioned media/`/_next/static`, 7-day SWR for UI art, revalidate for HTML/OG/favicon |
| **Thin public pages** | ❌ | Crawlable words: `/` ~2,400 · `/product` ~227 · `/legal` ~525 · `/waitlist` ~112 · `/scan/demo` ~67 |
| **Content depth** | ❌ | Only 5 marketing/legal pages. No guides, no comparisons, no examples, no changelog |
| **Search engine verification** | ❌ | No GSC / Bing verification meta or TXT record |
| **Analytics** | ❌ | No analytics or GSC/Bing access installed |
| **Email deliverability** | ❌ | Legal/support emails use `@orpe.xyz`; no MX records yet → mail bounces |
| **Entity signals** | ⚠️ | `Organization.sameAs` is empty; no X/LinkedIn/GitHub profiles linked; no `/about` page |
| **Icons / logo** | ⚠️ | Only an SVG favicon; no PNG favicon, `apple-touch-icon`, or raster logo for `Organization.logo` |
| **Sitemap freshness** | ⚠️ | Home/product/demo/waitlist have no `lastModified` |
| **AI crawler list** | ⚠️ | Missing a few active agents: `Claude-User`, `Perplexity-User`, `Google-NotebookLM`, `meta-externalagent`, `Amazonbot`, `DuckAssistBot` |
| **FAQ code hygiene** | ⚠️ | `apps/web/src/lib/faq.ts` hardcodes "$250 a year" and "two months free" instead of the pricing constants |

Bottom line: **the technical foundation is genuinely above average — most sites fail here.** What is missing is *what to rank* (content), *who vouches for you* (entity/off-site), and *instrumentation* (GSC, Bing, analytics).

---

## 3. Week 1 — external setup (do these yourself, ~1 hour total)

### 3.1 Google Search Console (highest priority)

You need a Google account you control.

1. Go to <https://search.google.com/search-console> → **Add property** → choose **Domain** → enter `orpe.xyz`.
   - Domain property covers `www`, apex, and all subdomains and survives host changes. Preferred over URL-prefix.
2. Google gives you a TXT record `google-site-verification=...`. Add it to Vercel DNS (nameservers are already Vercel):
   - Dashboard: **Vercel → your project → Domains → `orpe.xyz` → DNS Records → Add** → Type `TXT`, Name `@`, Value the full string.
   - Or CLI: `vercel dns add orpe.xyz @ TXT "google-site-verification=..."` (check with `vercel dns ls orpe.xyz`).
3. Click **Verify** (DNS can take a few minutes).
4. **Sitemaps** → submit `sitemap.xml` (full URL `https://orpe.xyz/sitemap.xml`).
5. **URL Inspection** → paste `https://orpe.xyz/`, `/product`, `/scan/demo`, `/waitlist` → **Request Indexing** for each. There is a small daily quota; don't waste it on legal pages.
6. Optional alternative: URL-prefix property + HTML meta tag. If you prefer that, add env support in `layout.tsx` (§4.1) and set `NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION` in Vercel.

Then check back weekly: **Pages** (indexed vs “Discovered – currently not indexed”), **Performance** (queries, impressions, CTR), **Core Web Vitals**, **Enhancements**.

### 3.2 Bing Webmaster Tools (feeds Copilot + ChatGPT discovery)

1. Go to <https://www.bing.com/webmasters> → sign in → **Add site** → `https://orpe.xyz`.
2. Fastest path: **Import from Google Search Console** (authorize once; it copies verification and sitemaps).
   - Alternative: meta tag `msvalidate.01` (env snippet in §4.1) or DNS TXT (follow the exact record Bing shows).
3. **Sitemaps** → confirm `https://orpe.xyz/sitemap.xml` is submitted.
4. Open **IndexNow** in the left nav — you'll connect the key from §4.3.
5. If available in your account, check **AI Performance** (Copilot citation reporting) monthly.

### 3.3 Email forwarding for `@orpe.xyz` (trust + schema validity)

Your structured data lists `support@`, `security@`, `privacy@` as contact points, and legal pages show `legal@` and `privacy@`. With no MX records all of them bounce — bad for users and a trust negative for both Google (E-E-A-T) and AI answer engines. Vercel DNS does not provide mailboxes, so choose one:

- **ImprovMX** (free forwarding): create account → add `orpe.xyz` → it gives MX records (typically `mx1.improvmx.com` priority 10, `mx2.improvmx.com` priority 20) and a TXT verification record → add them in **Vercel → Domains → orpe.xyz → DNS Records**. Forward `support@`, `security@`, `privacy@`, `legal@` to your inbox.
- **Zoho Mail** (free custom-domain mailbox tier) or **Google Workspace** (paid) if you want to *send* from `@orpe.xyz` too.
- Whichever you pick, add **SPF** (and DKIM if sending) as instructed by the provider. Do not add two SPF records.

Test with a real email to each alias before considering it done.

### 3.4 Analytics (currently none)

Without analytics you cannot see AI referrals, queries, or conversion paths.

- **Fastest (free):** enable **Vercel Web Analytics** — install `@vercel/analytics` in `apps/web`, render `<Analytics />` in `layout.tsx`, enable in the Vercel dashboard. Script is same-origin (`/_vercel/insights`), so the existing CSP should not need changes — verify in DevTools console after deploy.
- **Alternative:** GA4 or Plausible. If you add a third-party script, update `connect-src`/`script-src` in the CSP in `apps/web/next.config.mjs`.
- Whatever you pick, create a segment / report for referral hosts: `chatgpt.com`, `chat.openai.com`, `perplexity.ai`, `claude.ai`, `gemini.google.com`, `copilot.microsoft.com`, `bing.com`, `google.com`. Many AI referrals arrive with no referrer, so pair this with the prompt panel in §8.

### 3.5 Verify AI bots are not blocked at the edge

Vercel sits in front of the app. Check **Vercel → Project → Firewall** (Bot Protection, Attack Challenge Mode, custom WAF rules):

- Ensure nothing challenges or blocks `Googlebot`, `Bingbot`, `GPTBot`, `OAI-SearchBot`, `ChatGPT-User`, `ClaudeBot`, `Claude-User`, `Claude-SearchBot`, `PerplexityBot`, `Perplexity-User`.
- Attack Challenge Mode is for attacks — if you ever enable it, exclude verified bots and the AI user agents you want.
- This repo has no Cloudflare proxy in front of `orpe.xyz` (nameservers are Vercel), so there is no Cloudflare bot-fight setting to worry about.

---

## 4. Code changes to make in the repo

These are small and surgical. Ask to have them implemented together or do them manually.

### 4.1 Optional env-driven verification meta tags — `apps/web/src/app/layout.tsx`

Only needed if you verify by HTML tag instead of DNS. Add inside `metadata`:

```ts
verification: {
  google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION,
  other: process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION
    ? { "msvalidate.01": process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION }
    : {},
},
```

Then `vercel env add NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION production` etc. DNS TXT verification (recommended) needs no code.

### 4.2 Fix the thin crawlable pages (high impact)

AI crawlers and Bing read the first HTML response. Right now:

- **`/scan/demo`** (`apps/web/src/app/scan/demo/page.tsx`): the visible report is a client replay; the HTML has one sr-only `<h1>` and a JSON-LD block, ~67 words. Add a **server-rendered section below the replay** (or above it, collapsed visually) with:
  - an H2 "What this demo report shows" + 1 paragraph,
  - a bullet list of the finding categories in the demo (leaked key, auth issue, injection, dependency advisory — use the real fixture),
  - an H2 "How to read an Orpe report" (severity, evidence, fix prompt),
  - a short FAQ (3–4 Q&As) rendered visibly and mirrored with `faqPageNode`,
  - CTA links to `/product` and sign-up.
  - Target: 500–800 crawlable words on this URL.
- **`/product`** (~227 words): expand the server-rendered copy — how a scan works (upload vs URL), what the 36 checks cover, what the report contains, pricing, privacy — target 700–1,000 words. Keep the existing `HowTo` valid (visible steps must match schema).
- **`/waitlist`** (~112 words): decide whether the "founding beta" offer is still true. If yes, expand with what beta members get, who it's for, FAQ (target 400–600 words). If the beta is over, either redirect it to `/` or rewrite it as the current trial/Pro offer; don't leave a stale promise indexed.
- Add `lastModified` to every sitemap entry in `apps/web/src/app/sitemap.ts` using real content dates (a date constant updated when the page copy changes — not `new Date()` on every request, unless content truly changed).

### 4.3 IndexNow (Bing / Copilot instant indexing)

Google does not use IndexNow (and its Indexing API only accepts `JobPosting`/`BroadcastEvent` — do not try it for normal pages). Bing, Yandex, Seznam, Naver do.

1. Generate a key: `openssl rand -hex 16` → e.g. `a1b2c3...` (32 hex chars).
2. Create `apps/web/public/<key>.txt` containing exactly the key (one line, no quotes). The key is public by design.
3. Add `scripts/indexnow.mjs`:

```js
// Usage: node scripts/indexnow.mjs https://orpe.xyz/ https://orpe.xyz/product ...
const KEY = "<your-key>";
const HOST = "orpe.xyz";
const urls = process.argv.slice(2);
if (!urls.length) { console.error("no urls"); process.exit(1); }
const res = await fetch("https://api.indexnow.org/indexnow", {
  method: "POST",
  headers: { "content-type": "application/json; charset=utf-8" },
  body: JSON.stringify({
    host: HOST,
    key: KEY,
    keyLocation: `https://${HOST}/${KEY}.txt`,
    urlList: urls,
  }),
});
console.log("IndexNow:", res.status, res.statusText);
if (!res.ok) process.exit(1);
```

4. Call it from `.github/workflows/ci.yml` after the production deploy/smoke step (or from `scripts/deploy-prod.mjs`), passing the URLs from `sitemap.xml`.

### 4.4 Structured data upgrades — `apps/web/src/lib/seo.ts`

- **`Organization.sameAs`** — add every real profile once created (§7.1). Same name, same URL, same logo, same description everywhere:
  ```ts
  sameAs: [
    "https://x.com/<handle>",
    "https://www.linkedin.com/company/<slug>",
    "https://www.producthunt.com/products/orpe",
    "https://github.com/ABHISHEK-COLLABWE/scrut",
  ],
  ```
  Only include URLs that return 200 and represent Orpe. An empty `sameAs` is better than a 404.
- **`Organization.logo`** — preferably a square PNG ≥ 112×112 (512×512 is safe) at a stable URL, e.g. `/icon-512.png`, not just an SVG favicon. Also add `src/app/icon.png` (512×512), `src/app/apple-icon.png` (180×180), and `src/app/favicon.ico` so browsers, iOS bookmarks, and scrapers all get a raster icon.
- **Founder / about** — add `/about` (server-rendered, linked in the footer, included in sitemap and llms.txt) with the real founder name, role, relevant background, LinkedIn/X link, and a photo. Add a `Person` node to the graph (`@id: .../#founder`) and reference it from `Organization.founder`. This is the E-E-A-T signal Google and LLMs use to decide whether a security product is credible.
- **`SoftwareApplication`** — keep the two Offers. Add `aggregateRating` **only** after you have genuine, verifiable reviews on a third-party platform and follow Google's review-snippet policy (self-serving reviews on your own site are not eligible). Never invent numbers.
- **Guides/articles** — when content pages ship, add `Article` node with `headline`, `description`, `datePublished`, `dateModified`, `author` (ref to Person), `publisher` (ref to Organization), `image`, `mainEntityOfPage`; plus `BreadcrumbList` and `FAQPage` where visible Q&A exists. Add a `howToNode()`/`articleNode()` helper next to the existing ones so every page reuses the same graph IDs.
- **`FAQ_ITEMS` in `apps/web/src/lib/faq.ts`** — replace the hardcoded `$250` and "two months free" with `PRO_YEARLY_USD` and `PRO_YEARLY_SAVINGS_USD` from `@/lib/pricing` so FAQ copy and JSON-LD can never drift from the pricing cards.

### 4.5 robots.txt additions — `apps/web/src/app/robots.ts`

Extend `ANSWER_ENGINE_BOTS` (they already fall under `*`, so this is mostly documentation and protects you if you ever tighten the `*` group):

```ts
const ANSWER_ENGINE_BOTS = [
  "GPTBot", "OAI-SearchBot", "ChatGPT-User",
  "ClaudeBot", "Claude-User", "Claude-SearchBot",
  "PerplexityBot", "Perplexity-User",
  "Google-Extended", "Google-NotebookLM",
  "Applebot", "Applebot-Extended",
  "CCBot", "Bingbot", "DuckAssistBot",
  "meta-externalagent", "Amazonbot",
];
```

(Verify agent names against each vendor's current documentation before relying on them; `Google-Extended` and `Applebot-Extended` are consent tokens, not crawlers, so listing them is symbolic.)

Also exclude `/landing-v2` in robots.txt `PRIVATE_PATHS` (it is already `noindex`, but there is no reason to crawl it).

### 4.6 `llms.txt` / `llms-full.txt` tweaks

- Add the new `/about` and guide/comparison URLs to the generated `## Pages` section in `apps/web/src/app/llms.txt/route.ts` as they ship.
- Keep every fact sourced from modules (pricing, limits, legal links) — this file is already generated well; don't let hand-written copies drift.
- Optional: add `/llms-full.txt` returning a Markdown bundle of the key marketing pages + FAQ + pricing for agents that prefer one document. Generate it from the same `FAQ_ITEMS`/pricing modules.
- Consider a cache header on `/llms.txt` and `/sitemap.xml` like `public, max-age=0, s-maxage=3600, stale-while-revalidate=86400` — harmless and reduces function hits; correctness matters more than caching here.

### 4.7 Performance checks for Core Web Vitals

Field data (CrUX) only exists once real traffic accumulates, but verify now:

- Run <https://pagespeed.web.dev/> on `https://orpe.xyz/` (mobile) and keep **LCP ≤ 2.5s, INP ≤ 200ms, CLS ≤ 0.1** at the 75th percentile.
- Watch the hero video: make sure it never blocks LCP (`preload="none"`/metadata, poster served first, no autoplay-blocking JS). If LCP is the hero title or poster, you are fine.
- The guide chat widget is already lazy-mounted; keep it that way (INP).
- Don't add heavy third-party scripts (chat widgets, heatmaps) to marketing pages.

---

## 5. Content plan — the biggest missing lever

Your home page is solid (~2,400 words, FAQ, pricing, demo). But a site with 4 thin marketing pages has almost no surface area to rank for anything except the brand name. Search and LLM citations come from **pages that answer a specific question**.

### 5.1 Page clusters to build (prioritized)

| Priority | URL | Target queries / prompts | Type | Notes |
| --- | --- | --- | --- | --- |
| 1 | `/guides/vibe-coding-security` | "vibe coding security", "is vibe coding safe", "AI generated code security risks", "how to secure an app built with AI" | Pillar guide (~2,500 words) | The hub. Covers why AI-generated apps get breached (secrets in client, missing RLS, open endpoints, insecure auth, dependency risk), a pre-launch checklist, where Orpe fits, links to every child guide. Visible FAQ + `FAQPage` + `Article` + `BreadcrumbList` |
| 2 | `/guides/supabase-security-checklist` | "Supabase RLS checklist", "Supabase security best practices", "Supabase anon key exposed" | Stack checklist (~1,500 words) | Real, correct SQL/code examples. `HowTo` + `FAQPage`. Bottom CTA to `/scan/demo` and `/product` |
| 3 | `/guides/nextjs-security-checklist` | "Next.js security checklist", "Next.js app router security" | Stack checklist | Server actions, env exposure (`NEXT_PUBLIC_*`), middleware auth, headers/CSP, dependency audit |
| 4 | `/compare/orpe-vs-snyk` | "Orpe vs Snyk", "Snyk alternative for indie apps" | Honest comparison | Table: best for, code/secret/SAST/DAST, AI red-team, pricing, setup time. Say plainly where Snyk is stronger (broader SCA/IDE/enterprise) — credibility wins citations |
| 5 | `/guides/lovable-app-security` (then Bolt/v0/Replit if traffic responds) | "Lovable security", "secure Lovable app before launch" | Stack guide | Platform-specific pitfalls + steps |
| 6 | `/compare/orpe-vs-github-advanced-security` | "GitHub Advanced Security alternative", "CodeQL for indie devs" | Honest comparison | GHAS is per-committer pricing and GitHub-centric; Orpe scans zip/live URL with AI triage |
| 7 | `/guides/firebase-security-rules-checklist` | "Firebase security rules checklist", "Firestore rules test" | Stack checklist | Mirror of Supabase page |
| 8 | `/examples` + `/examples/[slug]` | "leaked API key report example", "sample security audit report" | Real anonymized scan walkthroughs | Use real findings (yours or demo scans) with evidence + fix prompt. Great AEO/GEO fuel |
| 9 | `/guides/secrets-in-vibe-coded-apps` | "API key in frontend code", "exposed OpenAI key what to do" | Incident guide | High-urgency queries; include "rotate first, then scan" steps |
| 10 | `/about` + `/changelog` | brand, "Orpe founder", "Orpe updates" | Trust + freshness | Real founder bio; real dated releases. `AboutPage`/`Person` schema |

Rules for every page:

- **One page = one primary query/intent.** Don't merge "Supabase checklist" and "Firebase checklist".
- **Server-rendered HTML** (Next.js server component or MDX). All facts, tables and FAQ visible without JS.
- **Answer first:** a 40–60 word direct answer directly under the H1, then depth.
- **Question-shaped H2/H3s** taken from real questions (mine the guide-chat `/api/chat/guide` questions and sales/waitlist emails).
- **Author byline + dates:** real person, `datePublished`/`dateModified` in JSON-LD, visible "Updated <date>".
- **Internal links:** each guide links to the pillar, 2–3 sibling guides, `/product`, `/scan/demo`, and a CTA. Link back from the pillar and from the home page footer where natural.
- **Add to `sitemap.ts` and `llms.txt`** at the same time the page ships.
- **No keyword stuffing**, no AI-generated filler. If a page doesn't contain something you know from actually building/running Orpe scans, cut it.

### 5.2 Content brief template

```
URL:
Primary query / prompt:
Secondary queries:
Search intent: informational / comparison / transactional
Direct answer (40–60 words):
H2 outline (question-shaped):
  1.
  2.
  3.
Key facts / examples / code snippets (with sources):
Internal links (in and out):
Schema: Article + FAQPage + BreadcrumbList (+ HowTo if step list)
Author + datePublished + dateModified:
CTA:
```

### 5.3 Cadence

- **Weeks 1–2:** pillar guide + Supabase checklist (fix thin pages first).
- **Weeks 3–4:** Next.js checklist + Orpe vs Snyk.
- **Month 2:** 2 more stack guides (Lovable, Firebase) + `/examples` + `/about`.
- **Ongoing:** 1–2 pieces/week until you cover each cluster, then refresh top pages quarterly (update examples, prices, screenshots, dates).

---

## 6. AEO playbook — winning the direct answer

1. **Answer-first blocks.** Every question H2 is followed by a 2–3 sentence, self-contained answer that makes sense if quoted without the rest of the page. LLM extraction and featured snippets both pull these.
2. **Keep FAQ JSON-LD 1:1 with visible HTML.** Home already does this (verified 5/5 questions visible). Repeat on every guide/comparison. Don't put answers only in the schema.
3. **Tables and lists over prose** for comparisons, checklists, pricing and limits. LLMs quote tables and bullets; they paraphrase walls of text.
4. **State facts as complete sentences with the subject named.** "Orpe costs $25/month for 10 scans" beats "Only $25/mo — 10 scans!". Self-contained sentences are what get lifted into answers.
5. **Facts consistency.** Price ($25/mo, $250/yr), trial (7 days, 2 scans/day), Pro allowance (10 scans/month), upload limit (150 MB), demo free. Currently these live in code modules and llms.txt — keep every new page reading from `pricing.ts` / `upload-limit.ts` or at minimum copy exactly. Contradictions between pages make LLMs drop or hedge mentions.
6. **Quotable definitions.** Add a glossary section or pages (e.g. "What is SAST?", "What is a leaked secret?", "What is RLS?") — definitional queries are heavily answered by AI Overviews and Perplexity.
7. **Snippet-length titles.** Titles front-load the query; descriptions are 140–160 chars and state the benefit + fact.
8. **Freshness signals.** Visible `Updated` dates + `dateModified`; add a `/changelog` with real release entries.
9. **Structured Q&A for the demo page.** After fixing `/scan/demo` HTML, add a visible FAQ ("Can I scan a live URL?", "Is the demo a real report?") with matching schema.
10. **Don't hide content behind tabs/accordions in JS.** CSS-only or server-rendered accordions are fine; client-only tabs risk being skipped by non-rendering crawlers.

---

## 7. GEO playbook — getting cited by ChatGPT, Perplexity, Claude, Gemini, Copilot

LLMs recommend things they (a) saw repeatedly in training/retrieval, (b) recognize as a distinct entity, and (c) can corroborate from independent sources. Your own website is necessary but not sufficient.

### 7.1 Entity consistency (do this in week 1–2)

- Create/claim every profile with **identical** name (`Orpe`), one-line description (use `SITE_DESCRIPTION`), URL (`https://orpe.xyz`), logo (same 512×512 PNG), and founder name:
  - X (Twitter), LinkedIn **company** page, GitHub repo/organization, Product Hunt, Crunchbase.
  - Review/directory sites where buyers look: G2, Capterra, GetApp, AlternativeTo, SaaSHub, PeerSpot.
  - AI tool directories: There's An AI For That, Toolify, Futurepedia (and similar).
  - Founder profile links back to Orpe on LinkedIn/X/HN.
- Add those URLs to `Organization.sameAs` (§4.4), to the site footer, and to `llms.txt` contact/identity section.
- Use the same founder name + photo + bio on `/about`, LinkedIn, Product Hunt, and author bylines.
- Decide the canonical brand spelling early: always "Orpe" (capital O), domain `orpe.xyz`, handle consistent (e.g. `@orpe_xyz` if free). "Orpe" is a short dictionary-ambiguous token, so always pair it with category: "Orpe — security review for vibe-coded apps". Brand queries like "Orpe security scanner" should be your target.

### 7.2 Get third-party corroboration

LLMs cite sources they see across the web, not just your site. Priorities:

1. **Product Hunt launch** — listing + real reviews; it's a source many AI tools draw from.
2. **Show HN / Hacker News** — a technical post ("Show HN: Orpe — security review for vibe-coded apps") with honest limitations; engage in comments.
3. **Reddit** — answer real questions in r/vibecoding, r/SideProject, r/SaaS, r/webdev, r/cybersecurity with genuinely useful answers; mention Orpe only where relevant and where self-promotion rules allow (otherwise just link the free demo/guide). Reddit threads are heavily represented in LLM training and retrieval.
4. **Developer platforms** — dev.to, Hashnode, Medium posts syndicated with `rel=canonical` to `orpe.xyz/guides/...`; cross-post to Indie Hackers.
5. **Listicles** — find "best vibe coding security tools / Lovable security / Supabase security audit" articles and honestly pitch inclusion (free demo for their readers is a fair hook).
6. **Expert quotes / PR** — respond to journalist/creator requests on developer security topics (Qwoted, Featured, Twitter DMs to newsletter authors); link back to `/about` and a relevant guide.
7. **Podcasts / YouTube** — a 20-minute walkthrough of a real scan (leaked key → fix) creates transcripts LLMs can index.

### 7.3 Original data and linkable assets (the GEO multiplier)

AI answers love statistics and named sources; journalists and listicles link to them.

- **"Orpe Vibe-Code Security Report"** — aggregate, anonymized statistics from real scans: % of scanned apps with exposed secrets, most common finding types by framework, median findings per app, share of "critical" findings confirmed by the AI judge after blue-team refutation. Publish quarterly with methodology, sample size, and charts.
  - **Privacy/legal check first:** only aggregate data; no customer-identifying info, no code snippets, no repo names. Confirm the Privacy Policy and Terms allow aggregate research; if not, add a line before collecting.
- **Free checklists/one-pagers** (PDF or web) for "pre-launch security checklist" — gated softly by email or ungated for links.
- **Free micro-tool** (e.g. "Paste a `next.config` / RLS policy and see issues", "exposed-key self-check") — link magnet; even a simple client-side checker earns citations.
- **Open-source component** — publish a small scanner rule pack or GitHub Action; GitHub links rank and appear in LLM training data.
- **Demo report as a public artifact** — `/scan/demo` already exists; make it a real case study (`/examples/...`) with "before/after" fixes.

### 7.4 Be where the models look

- Ensure **Bing indexation** (BWT + IndexNow) — a key retrieval source for Copilot and ChatGPT search.
- Ensure **Google indexation** (GSC) — powers AI Overviews/AI Mode.
- Check **`PerplexityBot`, `ChatGPT-User`, `Claude-User`** appear as 200s in Vercel logs (not challenged).
- Keep **`robots.txt` permissive** for AI agents (you already allow all majors). Do not block `Google-Extended`, `CCBot`, or training bots if visibility is the goal.
- Keep `llms.txt` accurate and add new pages; optionally add `llms-full.txt`.
- Make pages **quotable**: clear H2s, definitions, tables, numbers with dates.

### 7.5 Track and nudge

Run the prompt panel in §8 monthly. When an LLM omits or misstates Orpe:

- If it's missing from listicles → pitch those listicles or publish a comparison you can point to.
- If it cites a competitor's review site → get listed on the same site.
- If facts are wrong (price/limits) → check llms.txt, schema, and top pages for contradictions; fix the source; re-test in 4–6 weeks (retrieval updates are fast on Perplexity/Copilot, slower for training).

---

## 8. Measurement & monthly cadence

### 8.1 Dashboards to check weekly (10 minutes)

- **Google Search Console:** indexed pages count, impressions/clicks by query, CTR on `/` and `/product`, “Discovered – not indexed” (fix by adding internal links), Core Web Vitals, structured-data errors.
- **Bing Webmaster Tools:** indexed pages, sitemap status, crawl errors, IndexNow submissions.
- **Vercel Firewall/Logs:** any 4xx/5xx or challenges served to `Googlebot`, `Bingbot`, `GPTBot`, `OAI-SearchBot`, `ClaudeBot`, `PerplexityBot`.
- **Analytics:** sessions from AI referrers, organic sessions, sign-up conversions from organic/AI.

### 8.2 AI visibility prompt panel (monthly, 15 minutes)

Use a fresh/incognito chat with web access turned on where available. Record in a sheet: date, engine, prompt, Orpe mentioned? cited/linked? accurate? competitors mentioned.

| Engine | Prompts to run |
| --- | --- |
| ChatGPT (search on) | "What is the best security scanner for vibe-coded apps?" · "How do I secure a Lovable app before launch?" · "Orpe security review — is it legit and what does it cost?" |
| Perplexity | "best AI code security review tools 2026" · "Supabase RLS security checklist" · "Orpe vs Snyk" |
| Claude (web search) | "How can I check an AI-generated app for leaked API keys?" · "What does Orpe do?" |
| Gemini | "how to secure an app built with Cursor" · "Orpe security scanner review" |
| Copilot | "vibe coding security checklist" · "security scanner for Next.js apps" |

**North-star metrics over 90 days:**

1. Indexed pages: from 21 → 35+ (with 6–10 substantive guides).
2. GSC clicks and impressions on non-brand queries.
3. Number of prompt-panel prompts where Orpe is mentioned / cited (track % of 15 prompts).
4. Referring domains from real sites (GSC Links report), not directories only.
5. AI-referrer sessions in analytics (imperfect, directional).
6. Technical hygiene: 0 blockers, CWV pass on mobile, sitemap errors = 0.

### 8.3 Monthly maintenance

- Refresh 1–2 existing guides (update examples, dates, screenshots); bump `dateModified`.
- Add any new guide/comparison to `sitemap.ts`, `llms.txt`, footer links.
- Re-check pricing/limits consistency across site, FAQ, llms.txt, schema, and directories.
- Prune or redirect any page with zero impressions after 90 days (consolidate into a stronger page).

---

## 9. Do NOT do

- Don't buy backlinks, use PBNs, or spam comments/Reddit.
- Don't add fake `aggregateRating`/reviews or invented stats.
- Don't block AI crawlers in `robots.txt`, WAF, or Bot Protection while trying to be visible to AI.
- Don't cloak (different content for Googlebot vs users) or hide keyword-stuffed text.
- Don't duplicate pages across `www`/apex or multiple domains — canonicals already point to `https://orpe.xyz`; keep it that way.
- Don't rely on `llms.txt` alone; don't expect Google to use it.
- Don't use Google's Indexing API for normal pages (it's only for JobPosting/BroadcastEvent); use sitemaps + internal links + GSC URL Inspection.
- Don't let AI write thin, generic guides. Depth and real examples are the moat.
- Don't set `changefreq`/`priority` thinking they matter to Google (they're ignored; harmless to keep).

---

## 10. 30 / 60 / 90-day checklist

### First 7 days
- [ ] Google Search Console verified (DNS TXT), sitemap submitted, 4 key URLs requested for indexing
- [ ] Bing Webmaster Tools verified (import from GSC), sitemap confirmed
- [ ] `@orpe.xyz` MX/forwarding live; test email to support/security/privacy/legal
- [ ] Analytics live; AI-referrer segment/report saved
- [ ] Vercel Firewall checked — AI bots and Googlebot/Bingbot allowed
- [ ] Thin pages fixed: `/scan/demo` ≥ 500 words SSR, `/product` ≥ 700 words, `/waitlist` expanded or redirected
- [ ] Sitemap `lastModified` + FAQ pricing constants + extra AI bots + `/landing-v2` disallowed
- [ ] `/about` page with real founder bio + `Person` schema; `/about` in footer/sitemap/llms.txt
- [ ] Raster logo/app icons (`icon.png` 512, `apple-icon.png` 180, `favicon.ico`); `Organization.logo` → PNG
- [ ] IndexNow key file + post-deploy ping

### Days 8–30
- [ ] Profiles created: X, LinkedIn company, Product Hunt (upcoming), Crunchbase, GitHub; `sameAs` updated
- [ ] Directories: G2, Capterra, AlternativeTo, SaaSHub, There's An AI For That (as eligible)
- [ ] Publish `/guides/vibe-coding-security` (pillar) + `/guides/supabase-security-checklist`
- [ ] Publish `/compare/orpe-vs-snyk`
- [ ] Internal links from home/footer/pillar to new pages; add to sitemap + llms.txt
- [ ] Run first AI prompt panel; baseline recorded
- [ ] PageSpeed Insights mobile check on `/` and `/product`; fix any LCP/INP red flags

### Days 31–60
- [ ] Publish `/guides/nextjs-security-checklist` + `/guides/lovable-app-security`
- [ ] Publish `/examples` (2–3 real anonymized scan walkthroughs)
- [ ] Launch on Product Hunt; collect first real reviews
- [ ] 2 guest/syndicated posts (dev.to/Hashnode with canonical) + 1 Show HN / Indie Hackers post
- [ ] Pitch 5 "best vibe coding security tools / Lovable security" listicles
- [ ] Check GSC coverage + Bing indexation; fix any "Discovered – not indexed"
- [ ] Prompt panel #2 — note movement, fix fact errors

### Days 61–90
- [ ] Publish `/guides/firebase-security-rules-checklist` + one more comparison (`orpe-vs-github-advanced-security`)
- [ ] Publish first **Orpe Vibe-Code Security Report** (aggregate data) + a free checklist/micro-tool
- [ ] Add `Article`/`HowTo`/`FAQPage` schema to every guide; validate in Rich Results Test + Schema Markup Validator
- [ ] G2/Capterra reviews campaign to real users (no incentives for fake reviews)
- [ ] Prompt panel #3; review GSC clicks, referring domains, AI referrals
- [ ] Refresh top pages, prune dead ones, plan next quarter's cluster from GSC queries

---

## Appendix A — handy links

- Google Search Console: <https://search.google.com/search-console>
- Bing Webmaster Tools: <https://www.bing.com/webmasters>
- PageSpeed Insights: <https://pagespeed.web.dev/>
- Rich Results Test: <https://search.google.com/test/rich-results>
- Schema Markup Validator: <https://validator.schema.org/>
- IndexNow docs: <https://www.indexnow.org/documentation>
- Google Search Central (crawling/indexing/structured data): <https://developers.google.com/search/docs>
- Google crawler user-agent docs: <https://developers.google.com/search/docs/crawling-indexing/overview-google-crawlers>
- OpenAI crawler docs: <https://platform.openai.com/docs/bots>
- Anthropic crawler docs: search "Anthropic crawler user agents" in Anthropic support docs
- Perplexity crawler docs: <https://docs.perplexity.ai/guides/bots>

## Appendix B — Orpe facts to keep consistent everywhere

| Fact | Value | Source of truth |
| --- | --- | --- |
| Canonical URL | `https://orpe.xyz` | `apps/web/src/lib/seo.ts` (`FALLBACK_SITE_URL`) |
| Title | `Orpe — security review for vibe-coded apps` | `SITE_TITLE` in `seo.ts` |
| Pro monthly | $25 / month, 10 scans | `apps/web/src/lib/pricing.ts` |
| Pro annual | $250 / year (saves $50) | `pricing.ts` (only advertised when `yearlyPlanAvailable()`) |
| Free trial | 7 days, 2 scans per day (UTC), all scan types | `pricing.ts` |
| Demo | Free, no account: `/scan/demo` | `/scan/demo` |
| Upload limit | 150 MB (env-tunable) | `apps/web/src/lib/upload-limit.ts` |
| Built-in checks | 36 (13 secret, 11 SAST, 12 malicious-code) + dependency advisories | `llms.txt` / product copy |
| Support / security / privacy / legal | `@orpe.xyz` aliases | `apps/web/src/lib/legal/profile.ts` |
| Payments | Dodo Payments (merchant of record) | billing code / legal |

When pricing or limits change, update the module and the generated files (`llms.txt`, JSON-LD, FAQ) follow automatically — just re-check hand-written pages, directories, and comparison tables.
