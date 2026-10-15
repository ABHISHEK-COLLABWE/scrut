// Seed the preview visitor with two weeks of scan history.
// Usage: node scripts/seed-demo.mjs [visitorId]
// Reads DATABASE_URL from the root .env. Idempotent: wipes that visitor's
// scans first, then inserts a fresh, realistic spread.
import "dotenv/config";
import postgres from "postgres";
import crypto from "node:crypto";

const VISITOR = process.argv[2] ?? "f3641ef3-ab14-48b3-b369-5c1a1850dfec";
const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL not set");
  process.exit(1);
}
const sql = postgres(url);

const cuid = () => "c" + crypto.randomBytes(12).toString("hex");

const FINDINGS = {
  "secret-leak": [
    ["Hardcoded API key in client config", "secrets", ".env.local committed to repo"],
    ["Supabase service_role key shipped to the browser bundle", "secrets", "src/lib/supabase.ts"],
  ],
  "auth-bypass": [
    ["Admin route checks session client-side only", "sast", "app/admin/page.tsx"],
    ["JWT verified with algorithm: none", "sast", "middleware.ts"],
  ],
  "sql-injection": [["String-concatenated query in search endpoint", "sast", "api/search.ts"]],
  "cross-site-scripting": [["dangerouslySetInnerHTML on user bio", "sast", "components/Profile.tsx"]],
  "information-disclosure": [["Stack traces returned in production API errors", "sast", "api/error.ts"]],
  "denial-of-service": [["Unbounded regex on user input", "sast", "lib/validate.ts"]],
  "security-misconfiguration": [["CORS allows all origins with credentials", "sast", "next.config.js"]],
  "credential-exposure": [[".env file included in the uploaded archive", "secrets", ".env"]],
};

const SCANS = [
  { name: "my-lovable-app",   days: 13, score: 91, sev: { critical: 2, high: 2 } },
  { name: "landing-v2",       days: 12, score: 34, sev: { medium: 1, low: 1 } },
  { name: "my-lovable-app",   days: 10, score: 88, sev: { critical: 2, high: 1, medium: 1 } },
  { name: "blog-cursor",      days: 9,  score: 22, sev: { low: 2 } },
  { name: "saas-starter",     days: 7,  score: 62, sev: { high: 2, medium: 1 } },
  { name: "my-lovable-app",   days: 6,  score: 74, sev: { high: 2, medium: 2 } },
  { name: "dashboard-test",   days: 4,  score: 45, sev: { medium: 2, low: 1 } },
  { name: "my-lovable-app",   days: 3,  score: 69, sev: { high: 1, medium: 2 } },
  { name: "shopify-theme",    days: 2,  score: 18, sev: { low: 1 } },
  { name: "my-lovable-app",   days: 0,  score: 87, sev: { critical: 2, high: 2, medium: 2 } },
];

const SEV_OF_TYPE = {
  "secret-leak": ["critical", "high"],
  "auth-bypass": ["critical", "high"],
  "sql-injection": ["critical", "high"],
  "cross-site-scripting": ["high", "medium"],
  "information-disclosure": ["medium", "high"],
  "denial-of-service": ["medium", "low"],
  "security-misconfiguration": ["medium", "low"],
  "credential-exposure": ["critical", "high"],
};

function pickSev(sev, type) {
  const [a, b] = SEV_OF_TYPE[type];
  if ((sev.critical ?? 0) > 0) { sev.critical--; return a; }
  if ((sev.high ?? 0) > 0) { sev.high--; return a === "critical" ? "high" : a; }
  if ((sev.medium ?? 0) > 0) { sev.medium--; return b === "low" ? "medium" : b; }
  if ((sev.low ?? 0) > 0) { sev.low--; return "low"; }
  return "low";
}

try {
  await sql`DELETE FROM "Scan" WHERE "ownerId" = ${VISITOR}`;
  let n = 0;
  for (const s of SCANS) {
    const sev = { ...s.sev };
    const id = cuid();
    const created = new Date(Date.now() - s.days * 86_400_000 - (n % 5) * 3_600_000);
    const finished = new Date(created.getTime() + 90_000);
    const findings = [];
    const types = Object.keys(FINDINGS);
    for (let i = 0; i < 4 && i < types.length; i++) {
      const type = types[(n + i * 3) % types.length];
      const [title, source, path] = FINDINGS[type][i % FINDINGS[type].length];
      findings.push({
        severity: pickSev(sev, type),
        title, source, path,
        attackType: type,
        cwe: null, lines: "1-40", confidence: 80,
        whatIsWrong: `${title}. The pattern is present in the uploaded project and is reachable at runtime.`,
        whyItMatters: "An attacker who reaches this path can escalate it into account takeover, data exposure, or service disruption.",
        howToFix: "Move the secret server-side, validate at the trust boundary, and add a regression test that fails if the pattern returns.",
        dedupeKey: `${type}:${path}`,
      });
    }
    await sql`
      INSERT INTO "Scan" ("id", "ownerId", "status", "sourceName", "sourceKind",
        "riskScore", "verdictSummary", "stats", "createdAt", "startedAt", "finishedAt")
      VALUES (${id}, ${VISITOR}, 'done', ${s.name}, 'zip', ${s.score},
        ${`Risk ${s.score}/100 — ${s.score >= 70 ? "critical issues need attention" : s.score >= 40 ? "several weaknesses worth fixing" : "contained"}`},
        ${sql.json({ presence: { score: 60 } })}, ${created}, ${created}, ${finished})`;
    for (const f of findings) {
      await sql`
        INSERT INTO "Finding" ("id", "scanId", "severity", "title", "whatIsWrong", "whyItMatters",
          "howToFix", "attackType", "cwe", "path", "lines", "source", "confidence", "dedupeKey")
        VALUES (${cuid()}, ${id}, ${f.severity}, ${f.title}, ${f.whatIsWrong}, ${f.whyItMatters},
          ${f.howToFix}, ${f.attackType}, ${f.cwe}, ${f.path}, ${f.lines}, ${f.source}, ${f.confidence}, ${f.dedupeKey})`;
    }
    await sql`
      INSERT INTO "ScanEvent" ("id", "scanId", "agent", "level", "message")
      VALUES (${cuid()}, ${id}, 'SYSTEM', 'success', ${`Scan completed with ${findings.length} findings`})`;
    n++;
  }
  const [{ count }] = await sql`SELECT count(*)::int AS count FROM "Scan" WHERE "ownerId" = ${VISITOR}`;
  console.log(`seeded ${n} scans for ${VISITOR}; total in DB for visitor: ${count}`);
} finally {
  await sql.end();
}
