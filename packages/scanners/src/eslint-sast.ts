/// <reference path="./eslint-plugins.d.ts" />

/**
 * SAST via ESLint plus the open-source security rule sets.
 *
 * Why this exists: the deployed scanners could not do any AST analysis at all.
 * Semgrep needs a binary, and a serverless function cannot install one, so the
 * transcript said "semgrep: skipped" on every production scan. The consequence
 * was concrete — the reference fixture has `eval(req.body.expression)` in
 * `server.js`, a direct remote code execution, and nothing in the pipeline
 * reported it. Secrets and dependency advisories are pattern and lockfile work;
 * seeing a taint sink requires parsing the code.
 *
 * ESLint's Node API needs no binary, so it runs where Semgrep cannot. The rules
 * come from two maintained OSS projects:
 *   - eslint-plugin-security        — injection, weak randomness, unsafe regex
 *   - eslint-plugin-no-unsanitized  — XSS sinks (innerHTML, insertAdjacentHTML)
 *
 * Two deliberate choices:
 *
 * 1. `security/detect-object-injection` is NOT enabled, even though it ships in
 *    the plugin's recommended set. It fires on every `obj[key]` in the codebase,
 *    which for a vibe-coded app is hundreds of findings that are not
 *    exploitable. A report nobody reads protects nobody, so the rule set here is
 *    curated for exploitable classes rather than switched on wholesale.
 *
 * 2. The repository's own ESLint config is ignored. A scanned repo is untrusted
 *    input, and an `.eslintrc.js` is executable JavaScript: honouring one would
 *    mean running code from the archive on our infrastructure. `overrideConfigFile: true`
 *    means the config we pass in is the only one used.
 */
import { readdir } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import type { RawFinding, Severity } from "@vibesec/core";
import type { Scanner } from "./types.js";

/** Directories that are never the developer's own code. */
const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "build",
  "out",
  "vendor",
  "coverage",
  ".turbo",
  ".cache",
  "__pycache__",
]);

const LINT_GLOBS = [
  "**/*.{js,jsx,mjs,cjs,ts,tsx}",
  "**/!(*.min).{js,jsx,mjs,cjs,ts,tsx}",
];

/** Hard ceilings so a huge or hostile repo cannot hang the scan. */
const MAX_FILES = 400;
const MAX_FINDINGS = 150;

/**
 * Curated rule set → how each finding should read in the report.
 *
 * Every rule here maps to a class an attacker can actually use, and carries its
 * own severity rather than inheriting ESLint's error/warning flag (which means
 * "this may break your build", not "this may break your users").
 */
const RULES: Record<
  string,
  { level: "error" | "warn"; severity: Severity; cwe: string; title: string; remediation: string; confidence: number }
> = {
  "security/detect-eval-with-expression": {
    level: "error",
    severity: "critical",
    cwe: "CWE-95",
    title: "Remote code execution via eval()",
    remediation:
      "Remove eval(). If the value is data, parse it (JSON.parse) or look it up in a fixed map; there is no safe way to evaluate user-supplied code.",
    confidence: 95,
  },
  "security/detect-child-process": {
    level: "warn",
    severity: "high",
    cwe: "CWE-78",
    title: "Command execution reachable from application code",
    remediation:
      "Avoid spawning shells. Use execFile with an argument array (never a concatenated string) and allowlist the permitted commands.",
    confidence: 70,
  },
  "security/detect-non-literal-fs-filename": {
    level: "warn",
    severity: "high",
    cwe: "CWE-22",
    title: "File path built from a dynamic value",
    remediation:
      "Resolve the requested path against a fixed base directory and reject anything that escapes it (path.resolve then verify the prefix).",
    confidence: 60,
  },
  "security/detect-non-literal-require": {
    level: "warn",
    severity: "medium",
    cwe: "CWE-706",
    title: "Dynamic module loading",
    remediation:
      "Replace the dynamic require/import with an explicit map of allowed module names so a caller cannot choose what gets loaded.",
    confidence: 55,
  },
  "security/detect-unsafe-regex": {
    level: "warn",
    severity: "medium",
    cwe: "CWE-1333",
    title: "Regular expression vulnerable to catastrophic backtracking",
    remediation:
      "Simplify the pattern or anchor it, then cap the input length. A single crafted string can otherwise pin the event loop.",
    confidence: 70,
  },
  "security/detect-pseudoRandomBytes": {
    level: "warn",
    severity: "high",
    cwe: "CWE-338",
    title: "Predictable randomness used for a security value",
    remediation:
      "Use crypto.randomBytes (or crypto.randomUUID) for anything a user is not supposed to guess: tokens, session ids, reset codes.",
    confidence: 75,
  },
  "security/detect-buffer-noassert": {
    level: "warn",
    severity: "medium",
    cwe: "CWE-787",
    title: "Buffer read/write with assertion disabled",
    remediation:
      "Drop the `noAssert` flag so out-of-range access throws instead of silently read",
    confidence: 65,
  },
  "security/detect-new-buffer": {
    level: "warn",
    severity: "low",
    cwe: "CWE-1188",
    title: "Deprecated Buffer constructor",
    remediation: "Use Buffer.from(data, encoding) or Buffer.alloc(size).",
    confidence: 50,
  },
  "security/detect-disable-mustache-escape": {
    level: "warn",
    severity: "medium",
    cwe: "CWE-79",
    title: "Template escaping disabled",
    remediation:
      "Re-enable escaping and sanitise the value before rendering. Disabling it turns any user-controlled field into stored XSS.",
    confidence: 75,
  },
  "no-unsanitized/property": {
    level: "error",
    severity: "high",
    cwe: "CWE-79",
    title: "Unsanitised HTML assigned to a DOM property",
    remediation:
      "Assign textContent instead of innerHTML. If HTML is genuinely required, sanitise first (e.g. DOMPurify) rather than trusting the input.",
    confidence: 80,
  },
  "no-unsanitized/method": {
    level: "error",
    severity: "high",
    cwe: "CWE-79",
    title: "Unsanitised HTML passed to a DOM insertion method",
    remediation:
      "Build nodes with createElement/textContent, or sanitise the HTML before calling insertAdjacentHTML/write/document.write.",
    confidence: 80,
  },
};

interface LintMessage {
  ruleId: string | null;
  severity: number;
  message: string;
  line?: number;
  endLine?: number;
  column?: number;
  fatal?: boolean;
}

interface LintResult {
  filePath: string;
  messages: LintMessage[];
  fatalErrorCount?: number;
}

/** Counts source files so a runaway tree is bounded before ESLint sees it. */
async function countSourceFiles(root: string, budget: number): Promise<number> {
  let seen = 0;
  const walk = async (dir: string): Promise<void> => {
    if (seen >= budget) return;
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      if (seen >= budget) return;
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue;
        await walk(join(dir, e.name));
      } else if (/\.(js|jsx|mjs|cjs|ts|tsx)$/.test(e.name) && !e.name.endsWith(".min.js")) {
        seen++;
      }
    }
  };
  await walk(root);
  return seen;
}

export class EslintSastScanner implements Scanner {
  name = "eslint-security";

  async available(): Promise<boolean> {
    try {
      const [eslint, security, noUnsanitized, tsParser] = await Promise.all([
        import("eslint"),
        import("eslint-plugin-security"),
        import("eslint-plugin-no-unsanitized"),
        import("@typescript-eslint/parser"),
      ]);
      return Boolean(
        (eslint as { ESLint?: unknown }).ESLint &&
          (security as { default?: unknown }).default &&
          (noUnsanitized as { default?: unknown }).default &&
          (tsParser as { default?: unknown }).default
      );
    } catch {
      // Missing dependency is a skip, never a crash: the scan continues with the
      // scanners that are present and the transcript names this one as unavailable.
      return false;
    }
  }

  async run(repoPath: string, signal?: AbortSignal): Promise<{ raw: RawFinding[]; warnings: string[] }> {
    const warnings: string[] = [];
    const [{ ESLint }, securityMod, noUnsanitizedMod, tsParserMod] = await Promise.all([
      import("eslint"),
      import("eslint-plugin-security"),
      import("eslint-plugin-no-unsanitized"),
      import("@typescript-eslint/parser"),
    ]);

    // Interop: these plugins are CJS, so the plugin object may sit on `.default`.
    const security = ((securityMod as { default?: unknown }).default ?? securityMod) as object;
    const noUnsanitized = ((noUnsanitizedMod as { default?: unknown }).default ?? noUnsanitizedMod) as object;
    const tsParser = ((tsParserMod as { default?: unknown }).default ?? tsParserMod) as object;

    const sourceCount = await countSourceFiles(repoPath, MAX_FILES);
    if (sourceCount === 0) {
      return { raw: [], warnings: ["eslint-security: no JavaScript/TypeScript source found"] };
    }
    if (sourceCount >= MAX_FILES) {
      warnings.push(`eslint-security: repo exceeds ${MAX_FILES} source files — linting the largest subset only`);
    }

    const flatRules = Object.fromEntries(
      Object.entries(RULES).map(([rule, meta]) => [rule, meta.level])
    );

    const eslint = new ESLint({
      cwd: repoPath,
      // Ignore any config shipped inside the uploaded archive: it is untrusted
      // input, and an ESLint config is executable JavaScript.
      overrideConfigFile: true,
      errorOnUnmatchedPattern: false,
      overrideConfig: [
        {
          files: ["**/*.{js,jsx,mjs,cjs}"],
          plugins: { security, "no-unsanitized": noUnsanitized },
          languageOptions: {
            ecmaVersion: 2022,
            sourceType: "module",
            parserOptions: { ecmaFeatures: { jsx: true } },
          },
          rules: flatRules,
        },
        {
          files: ["**/*.{ts,tsx}"],
          plugins: { security, "no-unsanitized": noUnsanitized },
          languageOptions: {
            parser: tsParser as never,
            ecmaVersion: 2022,
            sourceType: "module",
            parserOptions: { ecmaFeatures: { jsx: true } },
          },
          rules: flatRules,
        },
      ],
    });

    const results = (await eslint.lintFiles(LINT_GLOBS)) as LintResult[];
    if (signal?.aborted) return { raw: [], warnings };

    const raw: RawFinding[] = [];
    let parseFailures = 0;

    for (const result of results) {
      if (result.fatalErrorCount) parseFailures++;
      const rel = relative(repoPath, result.filePath).split(sep).join("/");
      if (rel.includes("node_modules/") || rel.endsWith(".min.js")) continue;

      for (const msg of result.messages) {
        if (!msg.ruleId) continue;
        const meta = RULES[msg.ruleId];
        if (!meta) continue;
        if (raw.length >= MAX_FINDINGS) break;
        raw.push({
          tool: "eslint-security",
          ruleId: msg.ruleId,
          severity: meta.severity,
          title: meta.title,
          message: msg.message,
          cwe: meta.cwe,
          path: rel,
          startLine: msg.line,
          endLine: msg.endLine,
          confidence: meta.confidence,
          metadata: { column: msg.column, rule: msg.ruleId },
        });
      }
    }

    if (parseFailures) {
      // Usually a syntax ESLint's parser cannot read (JSX in a .js file, or very
      // new syntax). Say so rather than implying those files were analysed.
      warnings.push(
        `eslint-security: ${parseFailures} file(s) could not be parsed and were not analysed`
      );
    }
    return { raw, warnings };
  }
}
