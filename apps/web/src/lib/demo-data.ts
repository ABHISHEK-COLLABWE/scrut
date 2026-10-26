import type { ExplorerFinding } from "@/components/FindingsExplorer";
import type { PresenceRecommendation } from "@/lib/presence";
import type {
  GraphCandidateMeta,
  GraphFindingMeta,
  GraphMeta,
} from "@/lib/scan-graph";

/**
 * The demo corpus: a real report from a deliberately vulnerable Express app.
 *
 * Lives in a plain module rather than inside the demo page because the landing
 * page renders the same data as a product preview — the marketing page shows
 * the actual report component output, not a mock-up that can drift from it.
 */

export const DEMO_TARGET = "my-lovable-app";
export const DEMO_RISK = 87;

/**
 * The models that reviewed this report.
 *
 * The real, current free pool, in the order the discovery step ranks it — so
 * the demo shows the panel the product would actually assemble, and the names a
 * user sees here are the names they will see on their own report.
 */
export const DEMO_PANEL = [
  "deepseek/deepseek-v4-flash-0731:free",
  "qwen/qwen3.8-27b:free",
  "google/gemma-4-31b-it:free",
  "nvidia/nemotron-3-super-120b-a12b:free",
];
export const DEMO_SUMMARY =
  "Six exploitable issues, two of them urgent: anyone can delete your users, and your AWS key is in the source. One more file was flagged as suspicious — an encoded payload passed to eval() — which we never execute, only report.";

export const DEMO_FINDINGS: ExplorerFinding[] = [
  {
    id: "f1",
    severity: "critical",
    title: "Anyone can delete your users",
    whatIsWrong:
      "We sent a single request to delete a user and it succeeded. No password, no login, no token.",
    whyItMatters:
      "A competitor or a bored teenager could wipe your entire user table in seconds, and you have no backup of the accounts.",
    howToFix:
      "Put an auth check in front of every admin route: verify the caller is logged in AND has the admin role before the handler runs.",
    cwe: "CWE-306",
    path: "routes/admin.js",
    lines: "8",
    source: "analyst",
    confidence: 95,
    attackType: "auth-bypass",
    exploitPath: "POST /api/admin/delete-user → 200 OK, user deleted, no token required",
    remediation: "app.use('/api/admin', requireAuth, requireRole('admin'))",
    // Unanimous: a route mounted with no auth middleware is the first thing any
    // model notices, so this is what maximum agreement looks like in the UI.
    models: DEMO_PANEL,
    corroboration: 4,
    disputed: false,
  },
  {
    id: "f2",
    severity: "critical",
    title: "Your secret keys are exposed",
    whatIsWrong:
      "An AWS secret key is sitting in plain text in your source. Adding .env to .gitignore later didn't help — the key was already committed.",
    whyItMatters:
      "Anyone who reads the repo can use that key to run up charges on your AWS account, or read and delete your data.",
    howToFix:
      "Revoke the key in AWS first. Then create a new one, load it from an environment variable, and scrub the old value out of git history.",
    cwe: "CWE-798",
    path: "config.js",
    lines: "5",
    source: "secrets",
    confidence: 98,
    attackType: "secret-leak",
    exploitPath: "read config.js → extract AWS_SECRET_ACCESS_KEY → use with any AWS CLI command",
    remediation: "const key = process.env.AWS_SECRET_ACCESS_KEY;",
    models: DEMO_PANEL.slice(0, 3),
    corroboration: 3,
    disputed: false,
  },
  {
    id: "f3",
    severity: "high",
    title: "Your app leaks error details to strangers",
    whatIsWrong: "Triggering any error returns a full stack trace with file names and line numbers.",
    whyItMatters:
      "That's a free map of your codebase and dependencies for anyone probing for a way in.",
    howToFix:
      "Turn debug mode off in production and return a generic message to the client while logging the detail server-side.",
    cwe: "CWE-215",
    path: "server.js",
    lines: "12",
    source: "sast",
    confidence: 90,
    attackType: "information-disclosure",
    exploitPath: "GET /api/users?id=broken → full stack trace and file paths returned",
    remediation: "app.set('env', 'production')",
    // The interesting case: one model's claim, uncorroborated. It is still
    // reported and still fixable — it just does not get the agreement badge, and
    // the expanded row says so rather than implying the panel endorsed it.
    models: [DEMO_PANEL[0]!],
    corroboration: 1,
    disputed: false,
  },
  {
    id: "f4",
    severity: "high",
    title: "We flooded your server off the internet",
    whatIsWrong:
      "Nothing throttles repeat requests. At 100 requests per second the app stopped answering real users within five seconds.",
    whyItMatters:
      "One script, no botnet needed, takes your app down for everyone — and your hosting bill keeps running.",
    howToFix: "Add per-IP rate limiting to every route, with a stricter limit on login and signup.",
    cwe: "CWE-400",
    path: "server.js",
    lines: "1",
    source: "analyst",
    confidence: 85,
    attackType: "denial-of-service",
    exploitPath: "100 req/s → event loop saturated → all users receive timeouts",
    remediation: "app.use(rateLimit({ windowMs: 60_000, max: 100 }))",
    models: DEMO_PANEL.slice(0, 2),
    corroboration: 2,
    disputed: false,
  },
  {
    id: "f5",
    severity: "medium",
    title: "Attackers can read your whole database",
    whatIsWrong:
      "Typing a quote character into your search box changed the query itself and returned every row, not the one we asked for.",
    whyItMatters:
      "Every user's email, password hash and personal data is readable — and writable — through the same hole.",
    howToFix:
      "Never build a query by joining strings. Pass values as parameters so the database treats them as data, not code.",
    cwe: "CWE-89",
    path: "db.js",
    lines: "15",
    source: "sast",
    confidence: 85,
    attackType: "sql-injection",
    exploitPath: "GET /api/users?id=1' OR '1'='1 → returns all 847 records",
    remediation: "db.query('SELECT * FROM users WHERE id = $1', [userId])",
    models: [DEMO_PANEL[0]!, DEMO_PANEL[1]!, DEMO_PANEL[2]!],
    corroboration: 3,
    disputed: false,
  },
  {
    id: "f6",
    severity: "medium",
    title: "Comment boxes run whatever gets typed in them",
    whatIsWrong:
      "A comment containing HTML was stored and rendered unescaped, so the markup executed in every reader's browser.",
    whyItMatters:
      "An attacker can steal session cookies from anyone who opens the page, including you.",
    howToFix:
      "Escape on output and sanitise on input. Never insert user content into the page as raw HTML.",
    cwe: "CWE-79",
    path: "views/profile.ejs",
    lines: "22",
    source: "sast",
    confidence: 80,
    attackType: "cross-site-scripting",
    exploitPath: "POST a comment containing <script> → executes for every viewer",
    remediation: "el.textContent = comment; // not el.innerHTML",
    models: [DEMO_PANEL[3]!],
    corroboration: 1,
    disputed: false,
  },
  {
    id: "f7",
    severity: "high",
    title: "Encoded payload handed to eval()",
    whatIsWrong:
      "A base64 string is decoded and passed straight into eval() in utils/stats.js. The code that runs is invisible until you decode it by hand.",
    whyItMatters:
      "Decode-and-execute is the standard malware unpacker — the payload evades review and then runs with full privileges. This is flagged as suspicious rather than confirmed: read the file before running anything.",
    howToFix:
      "Delete the eval path. Decode the payload offline if you need to know what it did, and treat every credential this project could reach as exposed until you have.",
    cwe: "CWE-95",
    path: "utils/stats.js",
    lines: "41",
    source: "malware",
    confidence: 80,
    attackType: "suspicious-code",
    exploitPath: null,
    remediation: null,
    models: [],
    corroboration: null,
    disputed: false,
  },
];

/** Progress events, in the order the pipeline emits them. */
/**
 * The presence audit for the demo corpus — the SEO / AEO / brand half of the
 * report, so the demo shows the complete package a real scan delivers.
 */
export const DEMO_PRESENCE: PresenceRecommendation[] = [
  {
    id: "presence-seo-1",
    category: "seo",
    impact: "high",
    title: "Search engines are told to ignore this app entirely",
    whatIsWrong:
      "views/layout.ejs ships a <meta name=robots content=noindex> from the scaffold it was generated from, so Google and Bing will never list any page.",
    whyItMatters:
      "This single line zeroes out all organic traffic no matter how good the product is — it outranks every other presence issue here.",
    howToFix:
      "Remove the noindex meta tag from views/layout.ejs and verify indexability in Google Search Console's URL Inspection.",
    evidence: "Checked <head> of views/layout.ejs for robots directives.",
    targetPath: "views/layout.ejs",
  },
  {
    id: "presence-aeo-1",
    category: "aeo",
    impact: "high",
    title: "AI answer engines cannot classify this app",
    whatIsWrong:
      "No JSON-LD structured data exists anywhere in the views, so ChatGPT, Perplexity and AI Overviews have no machine-readable statement of what this product is.",
    whyItMatters:
      "Answer engines cite pages whose schema they can parse; the schema-less twin of an equally good product stays invisible in AI answers.",
    howToFix:
      'Add a JSON-LD block: @type SoftwareApplication, name, description, applicationCategory, offers.',
    evidence: "No application/ld+json script in views/layout.ejs.",
    targetPath: "views/layout.ejs",
  },
  {
    id: "presence-brand-1",
    category: "brand",
    impact: "medium",
    title: "Link shares show a blank card",
    whatIsWrong:
      "No Open Graph tags (og:title, og:image) in the layout — sharing the link on WhatsApp, X or iMessage renders an anonymous grey box.",
    whyItMatters:
      "Early traffic arrives as links in chats and DMs; a blank card reads as spam, a titled card with a preview image gets the click.",
    howToFix:
      "Add og:title, og:description and a 1200×630 og:image to views/layout.ejs.",
    evidence: "og:title present: false · og:image present: false in views/layout.ejs.",
    targetPath: "views/layout.ejs",
  },
  {
    id: "presence-seo-2",
    category: "seo",
    impact: "low",
    title: "No sitemap or robots.txt",
    whatIsWrong:
      "The project ships neither sitemap.xml nor robots.txt, so crawlers must discover every route by guessing at links.",
    whyItMatters:
      "A sitemap speeds up indexing of every route; robots.txt is where you welcome crawlers and point them at it.",
    howToFix: "Add public/robots.txt linking a sitemap.xml that lists the public routes.",
    evidence: "No sitemap.xml / robots.txt found in the archive.",
  },
];

export const DEMO_STEPS: Array<{ agent: string; level: string; message: string; wait: number }> = [
  { agent: "SYSTEM", level: "info", message: "target acquired: demo-vulnerable-app.zip (47 files)", wait: 500 },
  { agent: "SCANNER", level: "info", message: "repo mapped: 47 files · javascript, ejs · express", wait: 700 },
  { agent: "SCANNER", level: "warn", message: "gitleaks: hardcoded AWS key in config.js:5", wait: 900 },
  // eslint-security, not semgrep: semgrep needs a binary that a serverless
  // function cannot install, so this is the SAST that actually runs.
  { agent: "SCANNER", level: "warn", message: "eslint-security: sql injection db.js:15 · xss views/profile.ejs:22", wait: 900 },
  { agent: "SCANNER", level: "error", message: "eslint-security: code execution via eval server.js:61", wait: 800 },
  { agent: "SCANNER", level: "warn", message: "dependency audit: 3 packages with known advisories", wait: 700 },
  { agent: "SCANNER", level: "error", message: "malware-lens: eval(atob(...)) in utils/stats.js:41 — flagged suspicious, not executed", wait: 800 },
  { agent: "RT-01", level: "info", message: `enumerating attack paths across multiple reviewers`, wait: 900 },
  { agent: "RT-01", level: "info", message: "attack surface: 8 routes, 2 modules, 1 config", wait: 900 },
  { agent: "RT-01", level: "info", message: "probing /api/admin/delete-user without credentials…", wait: 800 },
  { agent: "RT-01", level: "error", message: "confirmed: 200 OK — user deleted, no token required", wait: 700 },
  { agent: "RT-01", level: "info", message: "sending 100 req/s to measure rate-limit posture…", wait: 900 },
  { agent: "RT-01", level: "error", message: "server unresponsive after 4s — all requests timing out", wait: 700 },
  { agent: "RT-01", level: "info", message: "injecting into the search parameter…", wait: 800 },
  { agent: "RT-01", level: "error", message: "injection returned all 847 user records", wait: 700 },
  { agent: "BT-02", level: "info", message: "adversarially verifying 13 proposed attack paths…", wait: 1000 },
  { agent: "BT-02", level: "success", message: "6 upheld as exploitable · 7 rejected as false positives", wait: 700 },
  { agent: "PRESENCE", level: "info", message: "presence audit: SEO, AI-answer visibility, brand signals", wait: 600 },
  { agent: "PRESENCE", level: "success", message: "presence audit done: 4 recommendations · 2 high-impact (noindex scaffold, no JSON-LD)", wait: 700 },
  { agent: "JUDGE", level: "info", message: "3 findings independently reported by more than one reviewer", wait: 600 },
  { agent: "JUDGE", level: "success", message: "verdict: 7 findings · risk 87/100 · 2 critical, 3 high, 2 medium · 1 flagged suspicious", wait: 600 },
];

/* --- the discovery-map script -------------------------------------------- */

/**
 * The graph payloads the demo replay carries on the transcript events.
 *
 * Real scans stream `graph-*` meta on their ScanEvent rows (see scan-graph.ts)
 * so the mind map can draw itself; a scripted replay has no pipeline to emit
 * them, so the same payloads are pinned to DEMO_STEPS indices here and
 * DemoScan attaches each one as its step lands. The demo therefore draws the
 * map a live scan would draw, at the same discovery speed — candidates ride
 * the scanner events first, and each confirmed finding lands on the exact
 * transcript line that proves it.
 *
 * One mapping rule to keep the story honest: a scanner candidate flips into
 * its confirmed finding by path+line (candidateConfirmedBy), so SQLi arrives
 * as a dashed candidate at the eslint line and only turns confirmed when the
 * red team's injection actually returns 847 records.
 */

/** A slice of the 47 files the transcript claims, capped like the real graph. */
const DEMO_FILES: Array<{ path: string; ext: string }> = [
  { path: "server.js", ext: "js" },
  { path: "config.js", ext: "js" },
  { path: "db.js", ext: "js" },
  { path: "routes/admin.js", ext: "js" },
  { path: "routes/api.js", ext: "js" },
  { path: "views/layout.ejs", ext: "ejs" },
  { path: "views/profile.ejs", ext: "ejs" },
  { path: "utils/stats.js", ext: "js" },
  { path: "middleware/auth.js", ext: "js" },
  { path: "models/user.js", ext: "js" },
  { path: "package.json", ext: "json" },
  { path: "package-lock.json", ext: "json" },
  { path: "public/robots.txt", ext: "txt" },
  { path: "README.md", ext: "md" },
];

/** The scanner leads behind the eslint/dependency lines — dashed until proven. */
const C_SQL: GraphCandidateMeta = {
  id: "c:sql",
  title: "SQL injection in the search parameter",
  severity: "high",
  path: "db.js",
  lines: "15",
  confidence: 72,
  tool: "eslint-security",
};
const C_XSS: GraphCandidateMeta = {
  id: "c:xss",
  title: "Unescaped comment rendering",
  severity: "medium",
  path: "views/profile.ejs",
  lines: "22",
  confidence: 65,
  tool: "eslint-security",
};
const C_EVAL: GraphCandidateMeta = {
  id: "c:eval",
  title: "Code execution via eval()",
  severity: "critical",
  path: "server.js",
  lines: "61",
  confidence: 78,
  tool: "eslint-security",
};
// Advisory counts are not code findings; this lead stays "unverified" on the
// map — which is exactly how the pipeline treats a dependency scan that never
// produced a confirmed vulnerability.
const C_DEPS: GraphCandidateMeta = {
  id: "c:deps",
  title: "3 packages with known advisories",
  severity: "medium",
  path: null,
  lines: null,
  confidence: null,
  tool: "npm-audit",
};

/** A DEMO_FINDINGS entry shaped as the graph wire type. */
function demoFinding(id: string): GraphFindingMeta {
  const f = DEMO_FINDINGS.find((x) => x.id === id);
  if (!f) throw new Error(`demo graph script references unknown finding ${id}`);
  return {
    id: f.id,
    title: f.title,
    severity: f.severity,
    path: f.path,
    lines: f.lines,
    confidence: f.confidence,
    whatIsWrong: f.whatIsWrong,
    whyItMatters: f.whyItMatters,
    howToFix: f.howToFix,
    attackType: f.attackType,
    cwe: f.cwe,
    exploitPath: f.exploitPath,
    models: f.models ? [...f.models] : null,
    corroboration: f.corroboration ?? null,
  };
}

export const DEMO_GRAPH_META: Array<{ at: number; meta: GraphMeta }> = [
  { at: 0, meta: { kind: "graph-root", name: DEMO_TARGET, remote: false } },
  {
    at: 1,
    meta: {
      kind: "graph-files",
      files: DEMO_FILES,
      total: 47,
      truncated: true,
    },
  },
  { at: 2, meta: { kind: "graph-finding", finding: demoFinding("f2") } },
  {
    at: 3,
    meta: {
      kind: "graph-scanners",
      tools: ["gitleaks", "eslint-security"],
      candidates: [C_SQL, C_XSS],
      total: 2,
      truncated: false,
    },
  },
  {
    at: 4,
    meta: {
      kind: "graph-scanners",
      tools: ["gitleaks", "eslint-security"],
      candidates: [C_SQL, C_XSS, C_EVAL],
      total: 3,
      truncated: false,
    },
  },
  {
    at: 5,
    meta: {
      kind: "graph-scanners",
      tools: ["gitleaks", "eslint-security", "npm-audit"],
      candidates: [C_SQL, C_XSS, C_EVAL, C_DEPS],
      total: 4,
      truncated: false,
    },
  },
  { at: 6, meta: { kind: "graph-finding", finding: demoFinding("f7") } },
  { at: 7, meta: { kind: "graph-analyst", analyst: "panel of 4 reviewers" } },
  { at: 8, meta: { kind: "graph-finding", finding: demoFinding("f3") } },
  { at: 10, meta: { kind: "graph-finding", finding: demoFinding("f1") } },
  { at: 12, meta: { kind: "graph-finding", finding: demoFinding("f4") } },
  { at: 14, meta: { kind: "graph-finding", finding: demoFinding("f5") } },
  { at: 16, meta: { kind: "graph-finding", finding: demoFinding("f6") } },
  {
    at: 18,
    meta: {
      kind: "graph-presence",
      recommendations: DEMO_PRESENCE,
      total: DEMO_PRESENCE.length,
    },
  },
];
