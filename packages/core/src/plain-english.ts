import type { Finding, Severity } from "./schemas.js";

/**
 * Plain-English layer.
 *
 * The product's whole promise is that a vibe coder can read the report. The
 * AI analyst writes this prose when an API key is configured, but the pipeline
 * must stay useful without one — so every finding gets a deterministic
 * what / why / fix derived from what the scanners actually saw.
 *
 * Rules for the copy: say what was found, say what an attacker gains, say what
 * to change. Never mention internal tool names, never apologise, never be
 * vague. Never echo a secret value back into the report.
 */

export const ATTACK_TYPES = [
  "secret-leak",
  "auth-bypass",
  "sql-injection",
  "xss",
  "command-injection",
  "path-traversal",
  "information-disclosure",
  "denial-of-service",
  "vulnerable-dependency",
  "misconfiguration",
  "suspicious-code",
  "other",
] as const;

export type AttackType = (typeof ATTACK_TYPES)[number];

/** Short label for the coverage chart / filter chips. */
export const ATTACK_TYPE_LABEL: Record<AttackType, string> = {
  "secret-leak": "Secret Leak",
  "auth-bypass": "Auth Bypass",
  "sql-injection": "SQL Injection",
  xss: "Cross-Site Scripting",
  "command-injection": "Command Injection",
  "path-traversal": "Path Traversal",
  "information-disclosure": "Information Disclosure",
  "denial-of-service": "Denial of Service",
  "vulnerable-dependency": "Vulnerable Dependency",
  misconfiguration: "Misconfiguration",
  "suspicious-code": "Suspicious Code",
  other: "Other",
};

const CWE_ATTACK_TYPE: Record<string, AttackType> = {
  "CWE-798": "secret-leak", // hardcoded credentials
  "CWE-259": "secret-leak",
  "CWE-321": "secret-leak",
  "CWE-312": "secret-leak", // cleartext storage
  "CWE-313": "secret-leak",
  "CWE-306": "auth-bypass", // missing authentication
  "CWE-287": "auth-bypass",
  "CWE-862": "auth-bypass", // missing authorization
  "CWE-863": "auth-bypass",
  "CWE-352": "misconfiguration", // CSRF
  "CWE-89": "sql-injection",
  "CWE-564": "sql-injection",
  "CWE-79": "xss",
  "CWE-80": "xss",
  "CWE-78": "command-injection",
  "CWE-77": "command-injection",
  "CWE-94": "command-injection", // code injection
  "CWE-22": "path-traversal",
  "CWE-23": "path-traversal",
  "CWE-200": "information-disclosure",
  "CWE-209": "information-disclosure",
  "CWE-215": "information-disclosure", // debug info
  "CWE-532": "information-disclosure", // secrets in logs
  "CWE-400": "denial-of-service",
  "CWE-770": "denial-of-service",
  "CWE-1333": "denial-of-service", // ReDoS
  "CWE-1035": "vulnerable-dependency",
  "CWE-1104": "vulnerable-dependency",
  "CWE-16": "misconfiguration",
  "CWE-693": "misconfiguration",
  "CWE-1188": "misconfiguration",
};

const TITLE_ATTACK_TYPE: Array<[RegExp, AttackType]> = [
  [/secret|api[-_ ]?key|credential|token|password|private key/i, "secret-leak"],
  [/unauth|missing auth|no auth|auth bypass|access control|idor|privilege/i, "auth-bypass"],
  [/sql|\binjection\b/i, "sql-injection"],
  [/xss|cross-site scripting/i, "xss"],
  [/command|shell|exec|\brce\b/i, "command-injection"],
  [/traversal|zip[-_ ]?slip|\.\.\//i, "path-traversal"],
  [/ssrf/i, "information-disclosure"],
  [/debug|stack trace|verbose error|disclos/i, "information-disclosure"],
  [/dos|denial|flood|rate limit|unbounded|regex/i, "denial-of-service"],
  [/vulnerab|outdated|advisory|cve-|deserializ/i, "vulnerable-dependency"],
  [/cors|header|csrf|misconfig|tls|ssl/i, "misconfiguration"],
  [/persistence|keylog|infostealer|wiper|obfusc|exfil|destructive|malware|suspicious/i, "suspicious-code"],
];

/** Classify a finding into an attack type, most specific signal first. */
export function attackTypeFor(finding: Pick<Finding, "source" | "cwe" | "title">): AttackType {
  // The malware lens reports hostile code, not exploitable code: its findings
  // are their own class regardless of the CWE they carry (an eval payload is
  // CWE-95, but "command injection" is the wrong story for it).
  if (finding.source === "malware") return "suspicious-code";
  if (finding.cwe) {
    const byCwe = CWE_ATTACK_TYPE[finding.cwe.toUpperCase()];
    if (byCwe) return byCwe;
  }
  if (finding.source === "secrets") return "secret-leak";
  if (finding.source === "deps") return "vulnerable-dependency";
  for (const [pattern, type] of TITLE_ATTACK_TYPE) {
    if (pattern.test(finding.title)) return type;
  }
  return "other";
}

function where(finding: Pick<Finding, "path" | "lines">): string {
  if (!finding.path) return "your project";
  return finding.lines ? `${finding.path} line ${finding.lines.split("-")[0]}` : finding.path;
}

export interface PlainEnglish {
  whatIsWrong: string;
  whyItMatters: string;
  howToFix: string;
}

/** Deterministic what / why / fix for a finding. */
export function plainEnglish(finding: Finding): PlainEnglish {
  const type = attackTypeFor(finding);
  const at = where(finding);
  const pkg = finding.title;

  switch (type) {
    case "secret-leak":
      return {
        whatIsWrong: `We found a live credential written directly into ${at}. The value is in the file itself, not in an environment variable.`,
        whyItMatters:
          "Anyone who sees this file — a public repo, a shared zip, a screenshot — can use that key as if they were you. For a cloud key that means bills you didn't run up, or your data deleted.",
        howToFix:
          finding.remediation ??
          "Revoke the exposed key in your provider's dashboard first, then move the value into an environment variable and add the file to .gitignore. Rotating matters more than deleting the line: a key that has been committed is still in git history.",
      };

    case "auth-bypass":
      return {
        whatIsWrong: `A request to ${at} succeeded without a valid login or permission check. The endpoint trusts whoever calls it.`,
        whyItMatters:
          "This is the one attackers look for first: it needs no special tooling, just a browser or curl. Whatever the endpoint does — deleting records, reading other people's data, changing settings — any stranger on the internet can do too.",
        howToFix:
          finding.remediation ??
          "Put an authentication and an authorization check in front of this route, and make the check happen on the server. Verify the caller's identity and that they own the specific record they asked for, not just that they are signed in.",
      };

    case "sql-injection":
      return {
        whatIsWrong: `User input reaches a database query in ${at} without being separated from the query itself, so input can change what the query does.`,
        whyItMatters:
          "An attacker can turn a normal request into one that reads, changes, or deletes anything in the database — including login tables. It is one of the fastest ways to lose all your users' data at once.",
        howToFix:
          finding.remediation ??
          "Use parameterized queries (placeholders) everywhere this query is built, and never concatenate or template user input into SQL. If you use an ORM, pass values as arguments rather than building the string yourself.",
      };

    case "xss":
      return {
        whatIsWrong: `Text that came from a request is written into a page at ${at} without being escaped, so the browser treats it as code.`,
        whyItMatters:
          "Anyone who can get a victim to open that link runs their own script in the victim's logged-in session — stealing cookies, changing account details, or posting as them.",
        howToFix:
          finding.remediation ??
          "Render this value as text, not markup (React does this by default — the usual cause is dangerouslySetInnerHTML or string-built HTML). If you genuinely need HTML, sanitize it with a maintained library first.",
      };

    case "command-injection":
      return {
        whatIsWrong: `Input at ${at} reaches a shell or code-evaluation call, so the input can be read as commands instead of data.`,
        whyItMatters:
          "This is remote code execution: an attacker can run commands on your server, read its environment variables — including your database and API keys — and pivot from there.",
        howToFix:
          finding.remediation ??
          "Call the program directly with an argument array instead of building a shell string, and never pass user input through eval. Validate the value against an allowlist of what you actually expect.",
      };

    case "path-traversal":
      return {
        whatIsWrong: `A file path at ${at} is built from user input, so it can be pointed outside the intended folder.`,
        whyItMatters:
          "An attacker can read files they were never meant to see — .env, private keys, source code — or overwrite files the app depends on.",
        howToFix:
          finding.remediation ??
          "Resolve the final path and confirm it still starts with the directory you intended before using it. Reject absolute paths and any entry containing .. .",
      };

    case "information-disclosure":
      return {
        whatIsWrong: `Details about how your app is built — ${pkg.toLowerCase()} — reach the browser at ${at}.`,
        whyItMatters:
          "Attackers use this as a map before attacking: file paths, library versions, and stack traces tell them exactly which known bug to try next. It is free reconnaissance for them.",
        howToFix:
          finding.remediation ??
          "Turn off debug or verbose output in production and return a generic error to the client, keeping the detail in your server logs instead.",
      };

    case "denial-of-service":
      return {
        whatIsWrong: `The operation at ${at} has no limit on how much work it will do for one request.`,
        whyItMatters:
          "A single hostile caller — or a loop of ordinary ones — can consume all your CPU, memory, or database connections and take the app down for everyone.",
        howToFix:
          finding.remediation ??
          "Cap the work per request: bound input size and iteration counts, add a timeout, and put a rate limit in front of the endpoint.",
      };

    case "vulnerable-dependency":
      return {
        whatIsWrong: `${pkg} is a package you depend on with a published security advisory.`,
        whyItMatters:
          "The bug is already public and the exploit is usually already written, so this is one of the cheapest things for an attacker to try. You inherit the problem without writing any of it yourself.",
        howToFix:
          finding.remediation ??
          "Upgrade the package to the fixed version, run your tests, and commit the lockfile. If the fix is breaking, pin the patch version until you can do the upgrade properly.",
      };

    case "misconfiguration":
      return {
        whatIsWrong: `${pkg} is configured insecurely at ${at}.`,
        whyItMatters:
          "Misconfiguration rarely breaks anything visibly, so it stays in place — and it frequently turns a minor bug into a serious one by removing a layer of protection around it.",
        howToFix:
          finding.remediation ??
          "Apply the secure setting shown in the fix, and check for the same pattern elsewhere in the project rather than patching this one location.",
      };

    case "suspicious-code":
      return {
        whatIsWrong: `${pkg} — ${at}. ${finding.reasoning?.trim() ?? "The pattern matches behavior associated with malicious software rather than an ordinary application bug."}`,
        whyItMatters:
          "This is not a bug in your app that a stranger could exploit — it is code that itself behaves the way malware does: persisting, stealing credentials, destroying data, or hiding what it does. If this project is yours end to end, the flag is probably a false alarm worth confirming; if you didn't write or review everything in this project, this is the row to take seriously first.",
        howToFix:
          finding.remediation ??
          "Read the flagged code and confirm it does what you intended. Never run it to find out what it does — read it statically. If you did not write it, remove it and rotate every credential the project could have touched.",
      };

    default:
      return {
        whatIsWrong: finding.reasoning?.trim()
          ? `At ${at}: ${finding.reasoning.trim()}`
          : `${pkg} was flagged at ${at}.`,
        whyItMatters:
          finding.exploitPath?.trim() ||
          "Left as it is, this gives an attacker a way into your app or its data that you did not intend to expose.",
        howToFix:
          finding.remediation?.trim() ||
          "Review the code at this location and remove the exposed path. If the finding is wrong, use Dispute below so it is recorded rather than ignored.",
      };
  }
}

/** Attach attackType + plain English to findings that don't have them yet. */
export function enrichFinding<T extends Finding>(finding: T): T & PlainEnglish & { attackType: AttackType } {
  const prose = plainEnglish(finding);
  return {
    ...finding,
    attackType: attackTypeFor(finding),
    whatIsWrong: finding.whatIsWrong?.trim() ? finding.whatIsWrong : prose.whatIsWrong,
    whyItMatters: finding.whyItMatters?.trim() ? finding.whyItMatters : prose.whyItMatters,
    howToFix: finding.howToFix?.trim() ? finding.howToFix : prose.howToFix,
  };
}

/**
 * One-paragraph verdict in the user's language. Used when no AI analyst is
 * configured so the report still opens with a sentence rather than counts.
 */
export function heuristicVerdict(findings: Finding[], score: number): string {
  if (findings.length === 0) {
    // Never a clean bill of health. Every scanner has blind spots and this
    // verdict is written at the moment they were not exercised: no app of real
    // size is actually spotless, and the copy must not imply otherwise.
    return "No exploitable issues surfaced in this pass — but a clean scan is a floor, not a verdict. Every scanner has blind spots, and code that has never been security-reviewed almost always has something worth fixing. Re-scan after any change to authentication, database queries, or file handling.";
  }
  const counts: Record<Severity, number> = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  for (const f of findings) counts[f.severity]++;

  const top = findings
    .filter((f) => f.severity === "critical" || f.severity === "high")
    .slice(0, 2)
    .map((f) => f.title.toLowerCase());

  const band = score >= 70 ? "Critical" : score >= 40 ? "Elevated" : "Low";
  const parts = [
    `${findings.length} issue${findings.length === 1 ? "" : "s"} found, ${counts.critical} critical and ${counts.high} high.`,
  ];
  if (top.length > 0) parts.push(`The two to fix first: ${top.join(", and ")}.`);
  parts.push(`Overall risk is ${score}/100 (${band.toLowerCase()} band).`);
  return parts.join(" ");
}
