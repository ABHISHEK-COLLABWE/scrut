import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

/**
 * Private surfaces are disallowed; the public marketing and legal pages are
 * open to every crawler, including the answer-engine bots. Individual private
 * routes also carry a noindex tag, so a bot that ignores this file still does
 * not index someone's dashboard or report.
 */
const PRIVATE_PATHS = [
  "/api/",
  "/dashboard",
  "/dashboard-preview",
  "/graph-preview",
  "/landing-v2",
  "/sign-in",
  "/sign-up",
];

const ANSWER_ENGINE_BOTS = [
  // OpenAI / ChatGPT
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  // Anthropic / Claude
  "ClaudeBot",
  "Claude-User",
  "Claude-SearchBot",
  // Perplexity
  "PerplexityBot",
  "Perplexity-User",
  // Google (Gemini / AI Overviews / NotebookLM) — consent tokens, not crawlers
  "Google-Extended",
  "Google-NotebookLM",
  // Apple, Meta, Amazon, DuckDuckGo, Microsoft, Common Crawl
  "Applebot",
  "Applebot-Extended",
  "meta-externalagent",
  "Amazonbot",
  "DuckAssistBot",
  "Bingbot",
  "CCBot",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", allow: "/", disallow: PRIVATE_PATHS },
      {
        userAgent: ANSWER_ENGINE_BOTS,
        allow: ["/", "/llms.txt"],
        disallow: PRIVATE_PATHS,
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}
