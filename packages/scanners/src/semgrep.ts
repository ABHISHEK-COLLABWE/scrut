import type { RawFinding } from "@vibesec/core";
import { exec, which } from "./fallbacks.js";
import { resolveBin, type Scanner } from "./types.js";

interface SemgrepResult {
  results?: Array<{
    check_id: string;
    path: string;
    start?: { line?: number };
    end?: { line?: number };
    extra?: {
      severity?: string;
      message?: string;
      metadata?: { cwe?: string | string[] };
    };
  }>;
  errors?: Array<{ message?: string }>;
}

export class SemgrepScanner implements Scanner {
  name = "semgrep";

  async available(): Promise<boolean> {
    return which(resolveBin("SEMGREP_BIN", "semgrep"));
  }

  async run(repoPath: string, signal?: AbortSignal) {
    const bin = resolveBin("SEMGREP_BIN", "semgrep");
    const warnings: string[] = [];

    const { stdout } = await exec(
      bin,
      [
        "scan",
        "--config", "p/owasp-top-ten",
        "--config", "p/secrets",
        "--json",
        "--quiet",
        repoPath,
      ],
      signal
    ).catch((err) => {
      warnings.push(`semgrep: ${String(err)}`);
      return { stdout: "" };
    });

    let parsed: SemgrepResult = {};
    try {
      parsed = JSON.parse(stdout) as SemgrepResult;
    } catch {
      warnings.push("semgrep: no parsable JSON output");
    }
    for (const e of parsed.errors ?? []) {
      if (e.message) warnings.push(`semgrep: ${e.message}`);
    }

    const raw: RawFinding[] = (parsed.results ?? []).map((r) => ({
      tool: "semgrep",
      ruleId: r.check_id,
      severity: mapSeverity(r.extra?.severity),
      title: shortRule(r.check_id),
      message: r.extra?.message,
      cwe: extractCwe(r.extra?.metadata?.cwe),
      path: r.path,
      startLine: r.start?.line,
      endLine: r.end?.line,
      confidence: 80,
    }));
    return { raw, warnings };
  }
}

function mapSeverity(s?: string): RawFinding["severity"] {
  switch ((s ?? "").toLowerCase()) {
    case "error":
    case "critical":
      return "critical";
    case "warning":
    case "high":
      return "high";
    case "info":
      return "low";
    default:
      return "medium";
  }
}

function shortRule(id: string): string {
  const tail = id.includes(".") ? id.split(".").slice(-1)[0]! : id;
  return tail.replace(/[-_]/g, " ").replace(/^\w/, (c) => c.toUpperCase());
}

function extractCwe(cwe?: string | string[]): string | undefined {
  const first = Array.isArray(cwe) ? cwe[0] : cwe;
  const m = first?.match(/CWE-\d+/);
  return m ? m[0] : undefined;
}
