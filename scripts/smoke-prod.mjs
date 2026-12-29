#!/usr/bin/env node
/**
 * Post-deploy smoke test. Fetches the routes a visitor actually hits and
 * fails loudly on anything short of a healthy page — this is the check the
 * deploy script gates production on, and the check CI runs after every merge
 * to main so a bad deploy is caught by a red job, not by a user.
 *
 * Usage:  node scripts/smoke-prod.mjs [baseUrl]
 *         SMOKE_BASE_URL=https://… node scripts/smoke-prod.mjs
 * Default baseUrl is the production alias.
 *
 * Health gets one extra invariant beyond "200": no string value anywhere in
 * the JSON may look like a URL. The endpoint is contractually redacted (tests
 * pin it), and a URL leaking here means that contract broke in a place the
 * unit tests cannot see — after a real deploy, against the real wiring.
 */
const base = (process.argv[2] || process.env.SMOKE_BASE_URL || "https://orpe.xyz").replace(/\/$/, "");
const TIMEOUT_MS = 15_000;

const CHECKS = [
  { name: "landing", path: "/", titleIncludes: "Orpe" },
  { name: "product", path: "/product", titleIncludes: "Security scanning for AI-built apps" },
  { name: "demo report", path: "/scan/demo", titleIncludes: "Live scan report" },
  { name: "waitlist", path: "/waitlist", titleIncludes: "Orpe early access" },
  { name: "about", path: "/about", titleIncludes: "About Orpe" },
  { name: "guides index", path: "/guides", titleIncludes: "Guides" },
  {
    name: "vibe coding security guide",
    path: "/guides/vibe-coding-security",
    titleIncludes: "Vibe coding security",
  },
  {
    name: "supabase security checklist",
    path: "/guides/supabase-security-checklist",
    titleIncludes: "Supabase security checklist",
  },
];

function findUrlStrings(value, found = []) {
  if (typeof value === "string") {
    if (/^https?:\/\//.test(value)) found.push(value);
  } else if (value && typeof value === "object") {
    for (const v of Object.values(value)) findUrlStrings(v, found);
  }
  return found;
}

async function fetchOk(path) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(base + path, { signal: ctrl.signal, redirect: "follow" });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

let failed = 0;
const fail = (msg) => {
  failed++;
  console.error(`  ✗ ${msg}`);
};
const pass = (msg) => console.log(`  ✓ ${msg}`);

console.log(`smoke: ${base}`);

for (const check of CHECKS) {
  try {
    const res = await fetchOk(check.path);
    if (res.status !== 200) {
      fail(`${check.name}: GET ${check.path} → ${res.status}`);
      continue;
    }
    const html = await res.text();
    const title = /<title[^>]*>([^<]*)<\/title>/.exec(html)?.[1] ?? "";
    if (!title.includes(check.titleIncludes)) {
      fail(`${check.name}: <title> "${title}" missing "${check.titleIncludes}"`);
      continue;
    }
    pass(`${check.name}: 200, title ok`);
  } catch (err) {
    fail(`${check.name}: GET ${check.path} threw ${err.cause?.code || err.name}`);
  }
}

try {
  const res = await fetchOk("/api/health");
  if (res.status !== 200) {
    fail(`health: GET /api/health → ${res.status}`);
  } else {
    const body = await res.json();
    if (body.service !== "web" || body.ok !== true) {
      fail(`health: unexpected shape ${JSON.stringify({ ok: body.ok, service: body.service })}`);
    } else {
      const leaks = findUrlStrings(body);
      if (leaks.length > 0) {
        fail(`health: redaction broken, URL-like string on the wire`);
      } else {
        pass(`health: 200, db ok, redaction intact (${body.totalMs}ms)`);
      }
    }
  }
} catch (err) {
  fail(`health: GET /api/health threw ${err.cause?.code || err.name}`);
}

if (failed > 0) {
  console.error(`smoke: ${failed} check(s) failed`);
  process.exit(1);
}
console.log("smoke: all checks passed");
