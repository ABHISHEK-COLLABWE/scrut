/**
 * Landing FAQ copy, shared by the accordion and the FAQPage structured data.
 *
 * One source keeps the answer engines reading exactly the words the page
 * shows — and keeps the plans described here matching the pricing cards.
 */
export const FAQ_ITEMS = [
  {
    q: "What does Scrut actually check?",
    a: "Every scan runs the built-in deterministic scanners: 13 secret checks (11 credential patterns plus committed .env and secret-file detection), 11 static-analysis rules for injection, XSS and unsafe filesystem or process use, 12 malicious-code rules, and npm advisories for every lockfile in the archive — 36 fixed checks plus dependency advisories. Optional gitleaks, Semgrep and Nuclei packs add their own rules when enabled. Then an AI red team proposes up to 15 attack paths from the code, a blue team tries to refute them, and a judge keeps only the ones the code supports.",
  },
  {
    q: "Is my code stored anywhere?",
    a: "The archive is deleted as soon as the scan finishes — the report does not need it. What remains is the report itself: findings, evidence and events, which stay until you delete that scan or close your account. Deleting a scan or an individual finding from the dashboard is immediate.",
  },
  {
    q: "How is this different from a linter or GitHub Advanced Security?",
    a: "Linters pattern-match source; Scrut works out exploit paths from your code, and probes the live URL when you give it one. The red team proposes how an attacker would chain the issues, the blue team kills false positives, and the judge keeps only findings with a working exploit path — so what you get is evidence, not noise.",
  },
  {
    q: "Can I try it before paying?",
    a: "Yes — the live demo at /scan/demo is a complete report from a real scan, open to everyone with no account and no card. It shows the full instrument stack, the evidence behind each finding, and the fix prompts. Scanning your own project needs Pro.",
  },
  {
    q: "How much does Pro cost?",
    a: "Pro is $25 a month for 10 repo scans, or $250 a year — two months free. It includes live URL scans of a deployed app, billed through Dodo Payments, and you can cancel any time from the dashboard. There is no free scan tier; the demo is the free showcase.",
  },
];
