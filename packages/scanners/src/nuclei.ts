import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RawFinding } from "@vibesec/core";
import { exec, which } from "./fallbacks.js";
import { resolveBin, type Scanner } from "./types.js";

// ---------------------------------------------------------------------------
// Nuclei (ProjectDiscovery, MIT) — live DAST attack engine, 9k+ templates.
// Needs a running target; the worker starts the user's app when possible
// (see live-target.ts). Without a binary or target this scanner is skipped
// with a warning, so local dev without nuclei still works end to end.
// ---------------------------------------------------------------------------

interface NucleiResult {
  "template-id"?: string;
  info?: {
    name?: string;
    severity?: string;
    description?: string;
    classification?: { cve_id?: string[]; cwe_id?: string[] };
  };
  type?: string;
  host?: string;
  "matched-at"?: string;
  "extracted-results"?: string[];
  curl?: string;
}

export interface NucleiRunOptions {
  targetUrl: string;
  templatesPath?: string;
  rateLimit?: number;
  timeoutSec?: number;
}

export class NucleiScanner implements Scanner {
  name = "nuclei";
  constructor(private readonly opts: NucleiRunOptions) {}

  async available(): Promise<boolean> {
    return which(resolveBin("NUCLEI_BIN", "nuclei"));
  }

  /** Not used by the pipeline (which calls `attack` directly) — satisfies Scanner. */
  async run(_repoPath: string, signal?: AbortSignal) {
    return this.attack(signal);
  }

  async attack(signal?: AbortSignal): Promise<{ raw: RawFinding[]; warnings: string[] }> {
    const bin = resolveBin("NUCLEI_BIN", "nuclei");
    const warnings: string[] = [];
    const dir = await mkdtemp(join(tmpdir(), "nuclei-"));
    const report = join(dir, "report.jsonl");

    const args = [
      "-u", this.opts.targetUrl,
      "-json",
      "-silent",
      "-nc", // no color
      "-rl", String(this.opts.rateLimit ?? 40),
      "-timeout", String(this.opts.timeoutSec ?? 5),
      "-retries", "1",
      "-severity", "medium,high,critical",
      "-o", report,
      // Politeness + safety rails: no destructive templates, no code exec templates
      "-exclude-tags", "intrusive,destructive,fuzz",
    ];
    const tpl = this.opts.templatesPath ?? process.env.NUCLEI_TEMPLATES?.trim();
    if (tpl) {
      for (const sub of ["http/cves", "http/vulnerabilities", "http/misconfiguration", "http/exposures"]) {
        args.push("-t", join(tpl, sub));
      }
    }

    await exec(bin, args, signal).catch((err) =>
      warnings.push(`nuclei: ${String(err).slice(0, 160)}`)
    );

    const raw: RawFinding[] = [];
    let text = "";
    try {
      text = await readFile(report, "utf8");
    } catch {
      warnings.push("nuclei: no report produced");
    }
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      let r: NucleiResult;
      try {
        r = JSON.parse(line) as NucleiResult;
      } catch {
        continue;
      }
      const sev = mapSeverity(r.info?.severity);
      if (!sev) continue;
      raw.push({
        tool: "nuclei",
        ruleId: r["template-id"] ?? "nuclei-match",
        severity: sev,
        title: r.info?.name ?? r["template-id"] ?? "Live exploit confirmed",
        message: r.info?.description ?? `Template matched against live app at ${r["matched-at"] ?? r.host}`,
        cwe: r.info?.classification?.cwe_id?.[0],
        cve: r.info?.classification?.cve_id?.[0],
        path: r["matched-at"]?.replace(this.opts.targetUrl, "") || undefined,
        startLine: undefined,
        confidence: 90, // template matched against the real running app
        metadata: { host: r.host, matchedAt: r["matched-at"], curl: r.curl, source: "live-dast" },
      });
    }
    await rm(dir, { recursive: true, force: true }).catch(() => {});
    return { raw, warnings };
  }
}

function mapSeverity(s?: string): RawFinding["severity"] | null {
  switch ((s ?? "").toLowerCase()) {
    case "critical": return "critical";
    case "high": return "high";
    case "medium": return "medium";
    case "low": case "info": case "informational": return "low";
    default: return null;
  }
}
