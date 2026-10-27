import { DEMO_FINDINGS } from "@/lib/demo-data";
import type { FindingRecord, ScanRecord } from "@/lib/scans";
import type { DashboardViewer } from "../dashboard/DashboardView";

/**
 * The dashboard capture corpus.
 *
 * `/dashboard-preview` renders the real DashboardView over this fixture so the
 * marketing capture (`public/dashboard-live.png`) can be regenerated without a
 * Clerk session and without writing rows into the shared database. It is the
 * same trick `/graph-preview` plays for the scan map: the product's own
 * components, deterministic inputs, no auth.
 *
 * The newest run is the demo report from lib/demo-data — the same findings the
 * public /scan/demo replay shows — so the capture and the demo tell one story.
 * The older runs are ordinary-vibe-app findings, there to give the wave, the
 * deltas and the applications list a realistic history.
 *
 * Numbers that the UI derives (critical count, exploit paths, file totals,
 * percentage deltas) are never written here: the dashboard computes them, so a
 * change to that logic shows up in the next capture instead of drifting.
 */

export const PREVIEW_VIEWER: DashboardViewer = {
  firstName: "Maya",
  email: "maya@studio.co",
  imageUrl: null,
};

interface FixtureFinding {
  severity: string;
  title: string;
  attackType: string;
  source: string;
  path: string;
  lines: string;
  confidence: number;
  whatIsWrong: string;
  whyItMatters: string;
  howToFix: string;
}

const POOL: Record<string, FixtureFinding> = {
  adminClientCheck: {
    severity: "critical",
    title: "Admin route checks the session in the browser",
    attackType: "auth-bypass",
    source: "sast",
    path: "app/admin/page.tsx",
    lines: "14",
    confidence: 92,
    whatIsWrong: "The admin gate is a client-side redirect, so the page still renders before the check runs.",
    whyItMatters: "Anyone can read the admin data straight from the server response.",
    howToFix: "Move the role check into the route handler or middleware so it runs before rendering.",
  },
  jwtUnsigned: {
    severity: "critical",
    title: "JWT accepted with no signature check",
    attackType: "auth-bypass",
    source: "sast",
    path: "middleware.ts",
    lines: "9",
    confidence: 96,
    whatIsWrong: "Tokens are decoded without verifying the signature or the algorithm.",
    whyItMatters: "A forged token with any user id is accepted as that user.",
    howToFix: "Verify the signature with a pinned algorithm and reject anything else.",
  },
  serviceRoleClient: {
    severity: "critical",
    title: "Service-role key shipped to the client bundle",
    attackType: "credential-exposure",
    source: "secrets",
    path: "src/lib/supabase.ts",
    lines: "6",
    confidence: 98,
    whatIsWrong: "The Supabase service-role key is read without a server-only guard, so it lands in the browser bundle.",
    whyItMatters: "That key bypasses row-level security entirely — every table is readable and writable.",
    howToFix: "Rotate the key, then keep it behind a server-only module and use the anon key in the browser.",
  },
  readOthersRecords: {
    severity: "high",
    title: "Users can read each other's records",
    attackType: "auth-bypass",
    source: "analyst",
    path: "api/orders/[id].ts",
    lines: "22",
    confidence: 88,
    whatIsWrong: "The order lookup never compares the row's owner to the caller.",
    whyItMatters: "Changing one id in the URL returns another customer's order.",
    howToFix: "Scope the query by the session's user id instead of trusting the path parameter.",
  },
  unescapedBio: {
    severity: "high",
    title: "Unescaped bio renders as HTML",
    attackType: "cross-site-scripting",
    source: "sast",
    path: "components/Profile.tsx",
    lines: "31",
    confidence: 84,
    whatIsWrong: "The bio is inserted with dangerouslySetInnerHTML and never sanitised.",
    whyItMatters: "A crafted bio executes in every visitor's session and can steal their cookies.",
    howToFix: "Render as text, or sanitise with a strict allow-list before inserting.",
  },
  concatSearch: {
    severity: "high",
    title: "Search query built by string concatenation",
    attackType: "sql-injection",
    source: "sast",
    path: "api/search.ts",
    lines: "18",
    confidence: 90,
    whatIsWrong: "The search term is joined into the SQL string instead of bound as a parameter.",
    whyItMatters: "A quote character turns the search box into a full database read.",
    howToFix: "Pass the term as a bound parameter.",
  },
  stackTraces: {
    severity: "medium",
    title: "Stack traces returned in production errors",
    attackType: "information-disclosure",
    source: "sast",
    path: "api/error.ts",
    lines: "12",
    confidence: 80,
    whatIsWrong: "The error handler serialises the exception, including its stack, to the client.",
    whyItMatters: "File paths and dependencies are a map for anyone probing the app.",
    howToFix: "Return a generic message and log the detail server-side.",
  },
  corsAll: {
    severity: "medium",
    title: "CORS allows every origin with credentials",
    attackType: "security-misconfiguration",
    source: "sast",
    path: "next.config.js",
    lines: "7",
    confidence: 86,
    whatIsWrong: "The CORS header is a wildcard while credentials are allowed.",
    whyItMatters: "Any site can make authenticated requests on a visitor's behalf.",
    howToFix: "Allow-list the app's own origins and keep credentials scoped to them.",
  },
  unboundedRegex: {
    severity: "medium",
    title: "Unbounded regex on user input",
    attackType: "denial-of-service",
    source: "sast",
    path: "lib/validate.ts",
    lines: "26",
    confidence: 78,
    whatIsWrong: "A nested-quantifier pattern runs against arbitrary user input.",
    whyItMatters: "One crafted string pins the event loop and stalls every request.",
    howToFix: "Bound the input length and replace the pattern with a linear one.",
  },
  unsignedWebhook: {
    severity: "high",
    title: "Webhook trusts unsigned payloads",
    attackType: "auth-bypass",
    source: "analyst",
    path: "api/stripe/webhook.ts",
    lines: "19",
    confidence: 91,
    whatIsWrong: "The handler parses the body without verifying the provider's signature.",
    whyItMatters: "Anyone who knows the URL can post fake payment events.",
    howToFix: "Verify the signature header with the shared secret before reading the body.",
  },
  dotenvCommitted: {
    severity: "medium",
    title: "Full .env file committed to the repo",
    attackType: "secret-leak",
    source: "secrets",
    path: ".env",
    lines: "1",
    confidence: 97,
    whatIsWrong: "The archive includes the environment file with live credentials.",
    whyItMatters: "Every key in it is readable by anyone with the repository.",
    howToFix: "Rotate the keys, remove the file from history, and load secrets at runtime.",
  },
  resetTokenNeverExpires: {
    severity: "critical",
    title: "Password reset token never expires",
    attackType: "auth-bypass",
    source: "analyst",
    path: "api/auth/reset.ts",
    lines: "24",
    confidence: 89,
    whatIsWrong: "Reset tokens are signed but carry no expiry and are never invalidated after use.",
    whyItMatters: "An old reset link in an inbox or a log stays a permanent account takeover.",
    howToFix: "Give tokens a short lifetime, single use, and bind them to the current password.",
  },
  anyExtension: {
    severity: "high",
    title: "File upload accepts any extension",
    attackType: "security-misconfiguration",
    source: "sast",
    path: "api/upload.ts",
    lines: "15",
    confidence: 85,
    whatIsWrong: "The upload checks the filename's text but never the file's magic bytes.",
    whyItMatters: "An executable or script can be stored where the app serves it.",
    howToFix: "Allow-list content types, verify magic bytes, and serve uploads from a separate origin.",
  },
  cookieSameSite: {
    severity: "medium",
    title: "Session cookie missing SameSite",
    attackType: "security-misconfiguration",
    source: "sast",
    path: "lib/session.ts",
    lines: "11",
    confidence: 76,
    whatIsWrong: "The session cookie is set without SameSite or a strict domain.",
    whyItMatters: "Cross-site requests arrive with the session attached.",
    howToFix: "Set SameSite=Lax, Secure and HttpOnly on the session cookie.",
  },
  idorInvoice: {
    severity: "high",
    title: "Invoice download trusts the URL id",
    attackType: "auth-bypass",
    source: "analyst",
    path: "api/invoices/[id].ts",
    lines: "13",
    confidence: 93,
    whatIsWrong: "The download route fetches by id without checking the invoice belongs to the caller.",
    whyItMatters: "Sequential invoice ids expose every customer's billing document.",
    howToFix: "Join the invoice to the session's account and 404 on any mismatch.",
  },
  debugPage: {
    severity: "medium",
    title: "Debug page exposed in production",
    attackType: "information-disclosure",
    source: "sast",
    path: "app/_debug/page.tsx",
    lines: "1",
    confidence: 82,
    whatIsWrong: "The debug route ships in the production build with no environment guard.",
    whyItMatters: "It prints configuration and environment names to anyone who visits the path.",
    howToFix: "Gate the route on a development check or remove it from the build.",
  },
  openAdvisory: {
    severity: "low",
    title: "Dependency with an open advisory",
    attackType: "security-misconfiguration",
    source: "npm-audit",
    path: "package-lock.json",
    lines: "1",
    confidence: 70,
    whatIsWrong: "One direct dependency has a published advisory without a fixed release pinned.",
    whyItMatters: "The vulnerable path is reachable from the request handler.",
    howToFix: "Upgrade to the patched major, or pin the fix and re-run the audit.",
  },
  themeKey: {
    severity: "high",
    title: "API key hardcoded in the theme script",
    attackType: "secret-leak",
    source: "secrets",
    path: "assets/theme.js",
    lines: "41",
    confidence: 95,
    whatIsWrong: "A live API key is a string literal in a file the browser downloads.",
    whyItMatters: "The key is public the moment the theme loads.",
    howToFix: "Rotate the key and proxy the call through a server route.",
  },
  openRedirect: {
    severity: "medium",
    title: "Open redirect after login",
    attackType: "security-misconfiguration",
    source: "analyst",
    path: "api/auth/callback.ts",
    lines: "17",
    confidence: 81,
    whatIsWrong: "The post-login destination is read from the query string without an allow-list.",
    whyItMatters: "A convincing sign-in link can land the visitor on an attacker's page.",
    howToFix: "Accept only same-origin paths for the redirect target.",
  },
  deleteNoOwner: {
    severity: "high",
    title: "DELETE endpoint has no ownership check",
    attackType: "auth-bypass",
    source: "analyst",
    path: "api/posts/[id].ts",
    lines: "28",
    confidence: 90,
    whatIsWrong: "The delete handler removes any row named in the path.",
    whyItMatters: "One request destroys another user's content.",
    howToFix: "Scope the delete to the session's user id and return 404 when it matches nothing.",
  },
  verboseSql: {
    severity: "medium",
    title: "Verbose SQL errors reach the client",
    attackType: "information-disclosure",
    source: "sast",
    path: "lib/db.ts",
    lines: "34",
    confidence: 79,
    whatIsWrong: "Driver errors are re-thrown with their message intact.",
    whyItMatters: "The message names tables and columns, which shortens an injection attack.",
    howToFix: "Translate driver errors into a generic response and log the original.",
  },
  selfPromote: {
    severity: "critical",
    title: "Anyone can promote themselves to admin",
    attackType: "auth-bypass",
    source: "analyst",
    path: "api/users/role.ts",
    lines: "21",
    confidence: 94,
    whatIsWrong: "The role update trusts a role field from the request body.",
    whyItMatters: "One request turns any account into an administrator.",
    howToFix: "Derive the role server-side and require an existing admin to grant it.",
  },
  storedXss: {
    severity: "high",
    title: "Stored XSS in the comment feed",
    attackType: "cross-site-scripting",
    source: "sast",
    path: "components/Comments.tsx",
    lines: "44",
    confidence: 87,
    whatIsWrong: "Comments are stored raw and injected as markup on render.",
    whyItMatters: "One comment runs in every reader's browser until it is removed.",
    howToFix: "Escape on output and sanitise on input.",
  },
  loginNoLimit: {
    severity: "medium",
    title: "No rate limit on password login",
    attackType: "denial-of-service",
    source: "analyst",
    path: "api/auth/login.ts",
    lines: "9",
    confidence: 74,
    whatIsWrong: "The login handler accepts unlimited attempts from one address.",
    whyItMatters: "Credential stuffing runs at full speed and the hashing cost stalls the server.",
    howToFix: "Add per-IP and per-account throttling with a short lockout.",
  },
  sourceMaps: {
    severity: "low",
    title: "Source maps published to production",
    attackType: "information-disclosure",
    source: "sast",
    path: "next.config.js",
    lines: "12",
    confidence: 68,
    whatIsWrong: "The build emits browser source maps that are served publicly.",
    whyItMatters: "Unminified sources hand an attacker the whole codebase.",
    howToFix: "Disable production source maps or upload them to the error tracker only.",
  },
  reportSqli: {
    severity: "high",
    title: "SQL injection in the report filter",
    attackType: "sql-injection",
    source: "sast",
    path: "api/reports.ts",
    lines: "37",
    confidence: 89,
    whatIsWrong: "The date-range filter is concatenated into the query.",
    whyItMatters: "The report endpoint can be turned into a read of any table.",
    howToFix: "Bind the filter values and validate them against a date parser.",
  },
  noSri: {
    severity: "medium",
    title: "Third-party script without an integrity hash",
    attackType: "security-misconfiguration",
    source: "sast",
    path: "app/layout.tsx",
    lines: "52",
    confidence: 72,
    whatIsWrong: "An external script is loaded with no integrity or crossorigin attribute.",
    whyItMatters: "A compromise at the CDN runs arbitrary code on every page.",
    howToFix: "Pin the script with Subresource Integrity and serve it from a controlled origin.",
  },
};

interface FixtureScan {
  id: string;
  name: string;
  /** Days before now the run finished. */
  daysAgo: number;
  files: number;
  risk: number;
  /** Pool keys, or the demo report for the newest run. */
  findings: string[] | "demo";
}

/* Newest first — the order listScans returns from the database. */
const SCANS: FixtureScan[] = [
  { id: "pv-01", name: "my-lovable-app", daysAgo: 0.09, files: 214, risk: 87, findings: "demo" },
  {
    id: "pv-02",
    name: "loopguard-main",
    daysAgo: 2,
    files: 186,
    risk: 71,
    findings: ["jwtUnsigned", "resetTokenNeverExpires", "selfPromote", "unescapedBio", "corsAll", "unboundedRegex"],
  },
  {
    id: "pv-03",
    name: "shopify-theme",
    daysAgo: 4,
    files: 96,
    risk: 58,
    findings: ["themeKey", "anyExtension", "stackTraces"],
  },
  {
    id: "pv-04",
    name: "dashboard-test",
    daysAgo: 5,
    files: 142,
    risk: 45,
    findings: ["deleteNoOwner", "openAdvisory"],
  },
  {
    id: "pv-05",
    name: "saas-starter",
    daysAgo: 7,
    files: 158,
    risk: 62,
    findings: ["serviceRoleClient", "concatSearch", "cookieSameSite"],
  },
  { id: "pv-06", name: "blog-cursor", daysAgo: 9, files: 74, risk: 22, findings: ["sourceMaps", "noSri"] },
  { id: "pv-07", name: "landing-v2", daysAgo: 11, files: 118, risk: 34, findings: ["unsignedWebhook", "loginNoLimit"] },
  {
    id: "pv-08",
    name: "snap-pdf-main",
    daysAgo: 12,
    files: 205,
    risk: 70,
    findings: ["idorInvoice", "verboseSql", "openRedirect"],
  },
  {
    id: "pv-09",
    name: "secura-vuln",
    daysAgo: 13,
    files: 96,
    risk: 79,
    findings: ["adminClientCheck", "storedXss", "reportSqli"],
  },
  {
    id: "pv-10",
    name: "lexjudex-api",
    daysAgo: 14,
    files: 130,
    risk: 88,
    findings: ["readOthersRecords", "dotenvCommitted", "debugPage"],
  },
];

function finding(scanId: string, key: string, i: number): FindingRecord {
  const f = POOL[key];
  if (!f) throw new Error(`dashboard fixture references unknown finding ${key}`);
  return {
    id: `${scanId}-f${i}`,
    scanId,
    severity: f.severity,
    title: f.title,
    whatIsWrong: f.whatIsWrong,
    whyItMatters: f.whyItMatters,
    howToFix: f.howToFix,
    attackType: f.attackType,
    cwe: null,
    path: f.path,
    lines: f.lines,
    source: f.source,
    confidence: f.confidence,
    reasoning: null,
    exploitPath: null,
    remediation: null,
    dedupeKey: `${f.attackType}:${f.path}`,
    models: [],
    corroboration: null,
    disputed: false,
    disputeReason: null,
  };
}

/** The demo report, shaped like a stored scan's findings. */
function demoFindings(scanId: string): FindingRecord[] {
  return DEMO_FINDINGS.map((f, i) => ({
    id: `${scanId}-f${i}`,
    scanId,
    severity: f.severity,
    title: f.title,
    whatIsWrong: f.whatIsWrong,
    whyItMatters: f.whyItMatters,
    howToFix: f.howToFix,
    attackType: f.attackType,
    cwe: f.cwe,
    path: f.path,
    lines: f.lines,
    source: f.source,
    confidence: f.confidence,
    reasoning: null,
    exploitPath: f.exploitPath,
    remediation: f.remediation,
    dedupeKey: `${f.attackType}:${f.path}`,
    models: f.models ?? [],
    corroboration: f.corroboration ?? null,
    disputed: f.disputed,
    disputeReason: null,
  }));
}

/**
 * The corpus, timestamped against the request instant so the wave always reads
 * as the last two weeks instead of freezing on the day this file was written.
 */
export function previewScans(nowMs: number): ScanRecord[] {
  return SCANS.map((s) => {
    const finishedAt = new Date(nowMs - s.daysAgo * 86_400_000);
    const createdAt = new Date(finishedAt.getTime() - 90_000);
    return {
      id: s.id,
      ownerId: "preview",
      status: "done",
      sourceName: s.name,
      sourceKind: "zip",
      riskScore: s.risk,
      verdictSummary: `Risk ${s.risk}/100 — ${s.risk >= 70 ? "critical issues need attention" : s.risk >= 40 ? "several weaknesses worth fixing" : "contained"}`,
      error: null,
      createdAt,
      startedAt: createdAt,
      finishedAt,
      stats: { files: s.files },
      findings:
        s.findings === "demo"
          ? demoFindings(s.id)
          : s.findings.map((key, i) => finding(s.id, key, i)),
      events: [],
    } satisfies ScanRecord;
  });
}
