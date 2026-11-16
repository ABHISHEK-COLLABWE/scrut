/**
 * Landing FAQ copy, shared by the accordion and the FAQPage structured data.
 *
 * One source keeps the answer engines reading exactly the words the page
 * shows — and keeps the plans described here matching the pricing cards.
 */
export const FAQ_ITEMS = [
  {
    q: "What does RepoRadar actually check?",
    a: "Every scan runs deterministic scanners — secrets (gitleaks), static analysis (ESLint security rules, Semgrep), and dependency audit (npm audit) — then an AI red team probes the running app while a blue team tries to refute each finding and a judge merges what survived. Over 220 checks in one pass.",
  },
  {
    q: "Is my code stored anywhere?",
    a: "The archive is deleted as soon as the scan finishes — the report does not need it. What remains is the report itself: findings, evidence and events, which stay until you delete that scan or close your account. Deleting a scan or an individual finding from the dashboard is immediate.",
  },
  {
    q: "How is this different from a linter or GitHub Advanced Security?",
    a: "Linters pattern-match source; RepoRadar attacks the app. The red team stages real exploits against your running routes, the blue team kills false positives, and the judge keeps only findings with a working exploit path — so what you get is evidence, not noise.",
  },
  {
    q: "What do I get in the free plan?",
    a: "One full scan a day, refilling at midnight UTC, with the complete instrument stack and the full report in the browser — no credit card, no time limit. The report is interactive: filter by severity, read the evidence, copy the fix prompts.",
  },
  {
    q: "How much does Pro cost?",
    a: "Pro is $5 a month, or $55 a year — the annual plan saves $5. Both include unlimited scans and live URL scans of a deployed app, billed through Dodo Payments, and you can cancel any time from the dashboard.",
  },
];
