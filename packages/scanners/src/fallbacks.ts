import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RawFinding } from "@vibesec/core";
import { resolveBin, type Scanner } from "./types.js";
import { regexSecretScan } from "./regex-secret.js";

export { regexSecretScan as regexSecretScanAvailable };

interface GitleaksFinding {
  RuleID?: string;
  Description?: string;
  StartLine?: number;
  EndLine?: number;
  File?: string;
}

export class GitleaksScanner implements Scanner {
  name = "gitleaks";

  async available(): Promise<boolean> {
    return which(resolveBin("GITLEAKS_BIN", "gitleaks"));
  }

  async run(repoPath: string, signal?: AbortSignal) {
    const bin = resolveBin("GITLEAKS_BIN", "gitleaks");
    const dir = await mkdtemp(join(tmpdir(), "gitleaks-"));
    const report = join(dir, "report.json");
    const warnings: string[] = [];

    await exec(
      bin,
      [
        "detect",
        "--source", repoPath,
        "--report-format", "json",
        "--report-path", report,
        "--no-git",
        "--redact",
        "--exit-code", "0",
      ],
      signal
    ).catch((err) => warnings.push(`gitleaks: ${String(err)}`));

    let parsed: GitleaksFinding[] = [];
    try {
      parsed = JSON.parse(await readFile(report, "utf8")) as GitleaksFinding[];
    } catch {
      warnings.push("gitleaks: no parsable report produced");
    }
    await rm(report, { force: true });

    const raw: RawFinding[] = parsed.map((f) => ({
      tool: "gitleaks",
      ruleId: f.RuleID ?? "hardcoded-secret",
      severity: "critical",
      title: `Hardcoded secret: ${f.Description ?? f.RuleID ?? "credential"}`,
      message:
        "A secret was committed in plaintext. Rotate this credential and load it from environment variables instead.",
      cwe: "CWE-798",
      path: f.File,
      startLine: f.StartLine,
      endLine: f.EndLine,
      confidence: 95,
    }));
    return { raw, warnings };
  }
}

export function which(bin: string): Promise<boolean> {
  return new Promise((resolve) => {
    const p = spawn("which", [bin], { stdio: "ignore" });
    p.on("error", () => resolve(false));
    p.on("close", (code) => resolve(code === 0));
  });
}

export function exec(
  bin: string,
  args: string[],
  signal?: AbortSignal
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { signal, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d: Buffer) => (stdout += d));
    child.stderr.on("data", (d: Buffer) => (stderr += d));
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0 ? resolve({ stdout, stderr }) : reject(new Error(stderr || `exit ${code}`))
    );
  });
}
