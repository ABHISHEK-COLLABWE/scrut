#!/usr/bin/env node
/**
 * Ping IndexNow (Bing / Copilot, Yandex, Seznam, Naver; Google does not use it)
 * with the URLs in the production sitemap after a deploy. Bing and Copilot
 * usually pick the change up within minutes instead of waiting for the next
 * scheduled crawl.
 *
 * Usage:
 *   node scripts/indexnow.mjs [baseUrl]
 *   node scripts/indexnow.mjs --dry-run [baseUrl]
 *
 * baseUrl defaults to https://orpe.xyz. The key is not duplicated here: the
 * script finds the 32-hex key file committed under apps/web/public (its name
 * is the key, its content is the key), which is the same file IndexNow fetches
 * at /<key>.txt to verify the submission.
 */
import { readdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC_DIR = join(root, "apps/web/public");
const DEFAULT_BASE = "https://orpe.xyz";
const ENDPOINT = "https://api.indexnow.org/indexnow";
const TIMEOUT_MS = 15_000;

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const positional = args.filter((a) => !a.startsWith("--"));
const base = (positional[0] || process.env.PROD_URL || DEFAULT_BASE).replace(/\/+$/, "");
const origin = new URL(base).origin;
const host = new URL(origin).host;

async function findKey() {
  let entries;
  try {
    entries = await readdir(PUBLIC_DIR);
  } catch {
    throw new Error(`cannot read ${PUBLIC_DIR}`);
  }
  const candidates = entries.filter((name) => /^[a-f0-9]{32}\.txt$/.test(name));
  const keys = [];
  for (const name of candidates) {
    const content = (await readFile(join(PUBLIC_DIR, name), "utf8")).trim();
    const key = name.replace(/\.txt$/, "");
    if (content === key) keys.push(key);
  }
  if (keys.length !== 1) {
    throw new Error(
      `expected exactly one 32-hex IndexNow key file in apps/web/public, found ${keys.length}`
    );
  }
  return keys[0];
}

async function fetchSitemapUrls() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${origin}/sitemap.xml`, {
      signal: ctrl.signal,
      headers: { accept: "application/xml,text/xml" },
    });
    if (!res.ok) throw new Error(`GET ${origin}/sitemap.xml → ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

function extractLocs(xml) {
  const urls = [];
  for (const match of xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) {
    const url = match[1]
      .replace(/&amp;/g, "&")
      .replace(/&lt;/g, "<")
      .replace(/&gt;/g, ">");
    try {
      if (new URL(url).host === host) urls.push(url);
    } catch {
      // Ignore malformed <loc> entries rather than submitting garbage.
    }
  }
  return [...new Set(urls)];
}

const key = await findKey();
const sitemapXml = await fetchSitemapUrls();
const urlList = extractLocs(sitemapXml);
if (urlList.length === 0) {
  console.error(`indexnow: no ${host} URLs found in ${origin}/sitemap.xml`);
  process.exit(1);
}

const payload = {
  host,
  key,
  keyLocation: `${origin}/${key}.txt`,
  urlList,
};

if (dryRun) {
  console.log(`indexnow (dry run): ${urlList.length} URL(s) for ${host}`);
  console.log(JSON.stringify(payload, null, 2));
  process.exit(0);
}

const ctrl = new AbortController();
const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
let res;
try {
  res = await fetch(ENDPOINT, {
    method: "POST",
    signal: ctrl.signal,
    headers: { "content-type": "application/json; charset=utf-8" },
    body: JSON.stringify(payload),
  });
} finally {
  clearTimeout(timer);
}

// IndexNow answers 200 (OK) or 202 (Accepted — key validation pending).
if (res.status !== 200 && res.status !== 202) {
  const body = await res.text().catch(() => "");
  console.error(`indexnow: ${res.status} ${res.statusText}${body ? ` — ${body.slice(0, 300)}` : ""}`);
  process.exit(1);
}
console.log(`indexnow: ${res.status} ${res.statusText} — submitted ${urlList.length} URL(s) for ${host}`);
