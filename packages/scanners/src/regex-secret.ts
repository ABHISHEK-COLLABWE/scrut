import { readFile, readdir, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import type { RawFinding } from "@scrut/core";

/**
 * Offline fallback secret scanner. Used when the gitleaks binary is not
 * installed. Pattern list kept deliberately small and high-precision.
 */

const SKIP_DIRS = new Set([
  "node_modules", ".git", "dist", "build", ".next", "out", "coverage",
  "vendor", "__pycache__", ".venv", "venv", "target",
]);
const TEXT_EXTS = new Set([
  ".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".json", ".env", ".yml", ".yaml",
  ".py", ".rb", ".go", ".php", ".java", ".kt", ".rs", ".sh", ".bash", ".md",
  ".txt", ".html", ".css", ".xml", ".toml", ".ini", ".cfg", "",
]);

/**
 * Files whose whole purpose is to hold a credential, matched on the file NAME.
 *
 * `extOf` cannot see these: `.env.local` and `.env.production` report
 * `.local` / `.production`, and a private key has no extension at all. They
 * used to be skipped for that reason — which mattered little while the analyst
 * shipped their contents to the model anyway. The analyst now withholds them
 * (see `isSecretBearingPath` in the analyst package), so this scanner is the
 * only thing left that reports a committed `.env.local`, and the two lists
 * have to agree or the finding silently disappears.
 */
const SECRET_FILE_NAME =
  /^(?:\.env(?:rc|\..+)?|.+\.env|id_(?:rsa|dsa|ecdsa|ed25519)|.+\.(?:pem|key|p12|pfx|jks|keystore|ppk)|\.netrc|\.npmrc|\.pgpass|\.htpasswd|credentials(?:\.json)?|secrets\.(?:json|ya?ml))$/i;

function isSecretFile(rel: string): boolean {
  const base = rel.split("/").pop() ?? "";
  // A template shows the shape of the config without carrying a value.
  if (/\.(example|sample|template)$/i.test(base)) return false;
  return SECRET_FILE_NAME.test(base);
}

const PATTERNS: Array<{ re: RegExp; rule: string; label: string; cwe: string }> = [
  { re: /(?:sk|pk)_(?:test|live)_[A-Za-z0-9]{20,}/, rule: "stripe-key", label: "Stripe secret key", cwe: "CWE-798" },
  { re: /AKIA[0-9A-Z]{16}/, rule: "aws-access-key", label: "AWS access key ID", cwe: "CWE-798" },
  { re: /(?:ghp|gho|ghu|ghs)_[A-Za-z0-9]{36,}/, rule: "github-token", label: "GitHub personal access token", cwe: "CWE-798" },
  { re: /glpat-[A-Za-z0-9_-]{20,}/, rule: "gitlab-token", label: "GitLab personal access token", cwe: "CWE-798" },
  { re: /AIza[A-Za-z0-9_-]{35}/, rule: "google-api-key", label: "Google API key", cwe: "CWE-798" },
  { re: /AIzaSy[A-Za-z0-9_-]{33}/, rule: "google-api-key", label: "Google API key", cwe: "CWE-798" },
  { re: /eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/, rule: "jwt-token", label: "Hardcoded JWT", cwe: "CWE-798" },
  { re: /-----BEGIN (?:RSA |EC |OPENSSH |PGP |DSA )?PRIVATE KEY-----/, rule: "private-key", label: "Private key material committed", cwe: "CWE-321" },
  { re: /(?:0x)?[a-fA-F0-9]{64}(?![a-fA-F0-9])/, rule: "hex-64-secret", label: "64-char hex secret (API keys, signing keys)", cwe: "CWE-798" },
  { re: /xox[baprs]-[A-Za-z0-9-]{10,}/, rule: "slack-token", label: "Slack token", cwe: "CWE-798" },
  { re: /sk-[A-Za-z0-9]{20,}T3BlbkFJ[A-Za-z0-9]{20,}/, rule: "openai-key", label: "OpenAI API key", cwe: "CWE-798" },
];

/**
 * `KEY=value` on its own line.
 *
 * Quotes are optional. The previous pattern required them, which meant the one
 * rule whose job is "this file should not be in the repo" was blind to the
 * unquoted form that real `.env` files actually use — including this repo's own
 * `fixtures/vuln-app/.env`. Values are still length-bounded and `#`-delimited
 * so a comment or a path fragment cannot pass for a credential.
 */
const ENV_ASSIGN =
  /^(?:export\s+)?((?:[A-Za-z0-9_]{2,64})\s*=\s*(?:['"`][^'"`\n]{8,}['"`]|[^\s#'"`][^\s#]{7,}))$/;

export async function regexSecretScan(
  repoPath: string,
  signal?: AbortSignal
): Promise<RawFinding[]> {
  const findings: RawFinding[] = [];
  await walk(repoPath, repoPath, async (file, rel) => {
    if (signal?.aborted) return;
    const ext = extOf(rel);
    const secretFile = isSecretFile(rel);
    if (!TEXT_EXTS.has(ext) && !secretFile) return;
    if (rel.includes(".env.example") || rel.includes("example")) return;
    let content: string;
    try {
      content = await readFile(file, "utf8");
    } catch {
      return;
    }
    if (content.includes("\u0000")) return; // binary

    const lines = content.split("\n");
    for (const { re, rule, label, cwe } of PATTERNS) {
      for (let i = 0; i < lines.length; i++) {
        const m = re.exec(lines[i]!);
        if (!m) continue;
        // Extra: flag generic KEY=SECRET assignments only in .env-ish files.
        // Inside a credential file the context is the file itself, so the
        // line need not also spell out "secret" to qualify.
        if (rule === "hex-64-secret" && !secretFile && !looksLikeSecretLine(lines[i]!)) continue;
        findings.push({
          tool: "regex-secret",
          ruleId: rule,
          severity: "critical",
          title: `Possible hardcoded secret: ${label}`,
          message: "A string matching a known secret format is present. Rotate the credential and load it from the environment instead.",
          cwe,
          path: rel,
          startLine: i + 1,
          endLine: i + 1,
          confidence: 85,
        });
      }
    }
    // .env files: flag assignments of UPPER_CASE=some-value
    if (ext === ".env" || rel.endsWith(".env") || rel.split("/").pop()?.startsWith(".env")) {
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        if (line.trim().startsWith("#")) continue;
        const m = ENV_ASSIGN.exec(line.trim());
        if (!m) continue;
        const key = line.trim().replace(/^export\s+/i, "").split("=")[0]?.trim() ?? "";
        if (isCommonNonSecret(key)) continue;
        findings.push({
          tool: "regex-secret",
          ruleId: "env-file-committed",
          severity: "medium",
          title: `Environment file committed to repo: ${key}=…`,
          message: "A .env-style file with secrets is inside the codebase. Move real values out, keep only .env.example, and purge history if already pushed.",
          cwe: "CWE-798",
          path: rel,
          startLine: i + 1,
          endLine: i + 1,
          confidence: 70,
        });
        break; // one finding per file is enough
      }
    }
  });
  return findings.slice(0, 200); // hard cap for pathological repos
}

async function walk(
  root: string,
  dir: string,
  fn: (file: string, rel: string) => Promise<void>
): Promise<void> {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      await walk(root, full, fn);
    } else if (entry.isFile()) {
      const rel = relative(root, full).split(sep).join("/");
      const st = await stat(full).catch(() => null);
      if (!st || st.size > 512 * 1024) continue;
      await fn(full, rel);
    }
  }
}

function extOf(p: string): string {
  const base = p.split("/").pop() ?? p;
  const dot = base.lastIndexOf(".");
  return dot === -1 ? "" : base.slice(dot).toLowerCase();
}

function looksLikeSecretLine(line: string): boolean {
  return /(?:secret|token|key|password|passwd|credential|api)/i.test(line);
}

function isCommonNonSecret(key: string): boolean {
  return /^(PORT|HOST|NODE_ENV|APP_URL|LOG_LEVEL|TZ|DEBUG|RATE_LIMIT|maxUploadSize)$/i.test(key);
}
