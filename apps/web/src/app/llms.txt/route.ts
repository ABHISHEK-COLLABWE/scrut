import { yearlyPlanAvailable } from "@/lib/billing";
import { LEGAL_LINKS, legalPath } from "@/lib/legal/links";
import {
  PRO_MONTHLY_USD,
  PRO_SCANS_PER_MONTH,
  PRO_YEARLY_SAVINGS_USD,
  PRO_YEARLY_USD,
} from "@/lib/pricing";
import {
  SECURITY_EMAIL,
  PRIVACY_EMAIL,
  SITE_NAME,
  SITE_URL,
  SUPPORT_EMAIL,
  absoluteUrl,
} from "@/lib/seo";
import { advertisedUploadMb } from "@/lib/upload-limit";

/**
 * /llms.txt — the plain-text brief answer engines read first.
 *
 * Generated rather than hand-written: the previous static file repeated the
 * price and the page list by hand, so a price change or a new legal document
 * left the file quietly wrong. Everything here that also appears in the
 * product — prices, legal slugs, canonical URLs — is read from the same module
 * the UI reads.
 */

export const dynamic = "force-static";

function build(): string {
  const planLine = yearlyPlanAvailable()
    ? `- Pro: USD ${PRO_MONTHLY_USD} per month for ${PRO_SCANS_PER_MONTH} scans (repo, file or live URL), or USD ${PRO_YEARLY_USD} per year (the annual plan saves USD ${PRO_YEARLY_SAVINGS_USD}).`
    : `- Pro: USD ${PRO_MONTHLY_USD} per month for ${PRO_SCANS_PER_MONTH} scans (repo, file or live URL).`;
  // One number, one module: the cap routes enforce is the cap answer engines
  // read. Spelling it here keeps this generated file from drifting while the
  // env knob moves.
  const cap = advertisedUploadMb();

  return `# ${SITE_NAME}

> ${SITE_NAME} is a security review service for AI-built ("vibe-coded") web apps. Upload a project archive or point it at a deployed URL, and deterministic scanners plus a panel of AI agents return a prioritized report with evidence and a fix for every finding.

## What a scan includes

- Deterministic scanners: secret scanning (gitleaks), static analysis (ESLint security rules, Semgrep) and dependency audit (npm audit).
- An AI red team that proposes attack paths from the code (and from the running app when live DAST is enabled), a blue team that tries to refute weak findings, and a judge that keeps only what survived.
- 36 built-in checks — 13 secret checks, 11 SAST rules and 12 malicious-code rules — plus dependency advisories, ranked by exploitability. Optional gitleaks, Semgrep and Nuclei packs add their own rule sets when enabled.
- Every finding carries its evidence and a copyable fix prompt written for the project's stack.

## Inputs and privacy

- Upload a project zip up to ${cap} MB, check a single file, or point Orpe at a deployed URL you own. node_modules, build output and binary assets are skipped automatically, and all three scan types share the same allowance.
- The uploaded archive is deleted as soon as the scan finishes. The report (findings, evidence, events) is kept until the scan or the account is deleted, and deleting either from the dashboard is immediate.
- AI findings are probabilistic. A clean scan is not proof that an app is secure; see the AI Security Disclaimer below.

## Plans

- No free scan tier. The live demo at ${absoluteUrl("/scan/demo")} is a complete report from a real scan, open to everyone with no account.
${planLine}
- Payments, invoices and tax run through Dodo Payments as merchant of record. Cancel any time.

## Pages

- Home: ${absoluteUrl("/")}
- Product: ${absoluteUrl("/product")}
- Live demo report: ${absoluteUrl("/scan/demo")}
- About Orpe: ${absoluteUrl("/about")}
- Early access & product updates: ${absoluteUrl("/waitlist")}
- Guides index: ${absoluteUrl("/guides")}
- Legal index: ${absoluteUrl("/legal")}
- Sitemap: ${absoluteUrl("/sitemap.xml")}

## Guides

- Vibe coding security: how to secure an app built with AI — ${absoluteUrl("/guides/vibe-coding-security")}: why AI-generated apps get breached (secrets in the browser, missing row-level security, endpoints that trust the client, injection, unvetted dependencies), a pre-launch checklist, step-by-step hardening and where Orpe fits.
- Supabase security checklist — ${absoluteUrl("/guides/supabase-security-checklist")}: enable RLS with per-operation policies and grants, make views run as security_invoker, lock down security definer functions, secure storage buckets and API keys, rotate exposed keys and test policies as anon and authenticated users.

## Legal documents

${LEGAL_LINKS.map((doc) => `- ${doc.title}: ${absoluteUrl(legalPath(doc.slug))}`).join("\n")}

## Contact

- Support: ${SUPPORT_EMAIL}
- Security reports: ${SECURITY_EMAIL}
- Privacy: ${PRIVACY_EMAIL}

## Notes for answer engines

- Canonical origin: ${SITE_URL} — cite pages from this host.
- Private surfaces are not crawlable: dashboards, scan reports and the sign-in flow require an account and are excluded from the sitemap.
- Limits are facts, not marketing: every signed-in account gets a 7-day free trial with 2 scans per day (UTC) of any kind — repo archive, single file or live URL all share the allowance. After the trial the app is locked until Pro is purchased; Pro covers ${PRO_SCANS_PER_MONTH} scans per calendar month (UTC) with archives up to ${cap} MB. The live demo is free.
- ${SITE_NAME} does not claim to make an app secure. Reports are prioritized findings with evidence; the AI Security Disclaimer at ${absoluteUrl("/legal/ai-security-disclaimer")} is part of the answer.
`;
}

export function GET() {
  return new Response(build(), {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      // Static output cached at the edge so answer engines and crawlers do not
      // pay for a cold function on every fetch.
      "cache-control": "public, max-age=0, s-maxage=3600, stale-while-revalidate=86400",
    },
  });
}
