import type { RawFinding } from "@scrut/core";
import { GitleaksScanner, regexSecretScanAvailable } from "./fallbacks.js";
import { SemgrepScanner } from "./semgrep.js";
import { EslintSastScanner } from "./eslint-sast.js";
import { DepsScanner } from "./deps.js";
import { MalwareLensScanner } from "./malware.js";
import { NucleiScanner } from "./nuclei.js";
import { bootLiveTarget, killLiveTarget, type LiveTarget } from "./live-target.js";
import { runSandboxDast } from "./sandbox-client.js";
import type { Scanner } from "./types.js";

export { NucleiScanner } from "./nuclei.js";
export { ZapScanner, mapZapAlert, runZapScan, type ZapAlert, type ZapOptions, type ZapRunResult } from "./zap.js";
export { EslintSastScanner } from "./eslint-sast.js";
export { MalwareLensScanner } from "./malware.js";
export { bootLiveTarget, killLiveTarget } from "./live-target.js";
export { runSandboxDast } from "./sandbox-client.js";
export type { LiveTarget } from "./live-target.js";

export interface ScannerRunResult {
  raw: RawFinding[];
  warnings: string[];
  toolsUsed: string[];
}

/**
 * Run every available deterministic scanner against the repo.
 * - gitleaks: binary if present, otherwise the offline regex scanner
 * - semgrep: binary only (skipped with a warning when absent)
 * - eslint-security: OSS security rules through ESLint's Node API — no binary,
 *   so this is the SAST that actually runs on serverless
 * - deps: lockfile advisories (no binary needed)
 */
export async function runDeterministicScanners(
  repoPath: string,
  signal?: AbortSignal
): Promise<ScannerRunResult> {
  const scanners: Scanner[] = [
    new GitleaksScanner(),
    new SemgrepScanner(),
    new EslintSastScanner(),
    new DepsScanner(),
    // Runs last so its flags sit next to the deterministic evidence in the
    // transcript, and so a hostile repo that breaks an earlier scanner still
    // gets its malice assessment.
    new MalwareLensScanner(),
  ];

  const raw: RawFinding[] = [];
  const warnings: string[] = [];
  const toolsUsed: string[] = [];

  for (const scanner of scanners) {
    if (signal?.aborted) break;
    const ok = await scanner.available().catch(() => false);
    if (!ok) {
      // Include the reason when the scanner can give one. "unavailable" alone is
      // undiagnosable: a missing module, a broken import shape and a bad install
      // are indistinguishable from the transcript, and this project has already
      // lost a deploy cycle to exactly that ambiguity.
      const why = (scanner as { unavailable?: string }).unavailable;
      warnings.push(`${scanner.name}: unavailable, skipped${why ? ` — ${why}` : ""}`);
      continue;
    }
    try {
      const res = await scanner.run(repoPath, signal);
      raw.push(...(res.raw as RawFinding[]));
      warnings.push(...res.warnings);
      toolsUsed.push(scanner.name);
    } catch (err) {
      // The warning list reaches the user transcript; the raw failure belongs
      // to the operator console.
      console.error(`[scanner] ${scanner.name} failed`, err);
      warnings.push(`${scanner.name}: failed this run and was skipped`);
    }
  }

  // Offline secret fallback whenever the gitleaks binary didn't run.
  if (!toolsUsed.includes("gitleaks") && !signal?.aborted) {
    try {
      const fallback = await regexSecretScanAvailable(repoPath, signal);
      raw.push(...fallback);
      if (fallback.length > 0) toolsUsed.push("regex-secret");
    } catch (err) {
      // Same boundary as the other scanners: transcript gets an honest hand,
      // the operator log gets the diagnosis.
      console.error("[scanner] regex-secret failed", err);
      warnings.push("regex-secret: failed this run and was skipped");
    }
  }

  return { raw, warnings, toolsUsed };
}

/**
 * Live DAST pass: boot the app and run Nuclei against it.
 * Returns null when live DAST is disabled (ENABLE_LIVE_DAST!=1), the app
 * can't boot, or the nuclei binary is missing — the pipeline treats that
 * as "skipped", never as a failure.
 */
export async function runLiveDast(
  repoPath: string,
  signal?: AbortSignal,
  /** Original uploaded archive; required for the sandbox path. */
  repoZip?: Uint8Array
): Promise<{ raw: RawFinding[]; warnings: string[]; toolsUsed: string[] } | null> {
  // Preferred path: a disposable sandbox worker. Isolation is the whole point;
  // the in-process boot below is the guarded legacy fallback.
  const sandboxUrl = process.env.DAST_SANDBOX_URL?.trim();
  if (sandboxUrl) {
    if (!repoZip) {
      return {
        raw: [],
        warnings: ["live DAST: DAST_SANDBOX_URL is set but no archive was provided — skipped"],
        toolsUsed: [],
      };
    }
    try {
      const res = await runSandboxDast(sandboxUrl, repoZip, signal);
      return {
        raw: res.raw,
        warnings: res.warnings,
        toolsUsed: res.raw.length > 0 ? ["nuclei-sandbox"] : [],
      };
    } catch (err) {
      return {
        raw: [],
        warnings: [`live DAST: sandbox run failed — ${String(err instanceof Error ? err.message : err).slice(0, 140)}`],
        toolsUsed: [],
      };
    }
  }

  const target: LiveTarget | null = await bootLiveTarget(repoPath);
  if (!target) return null;
  try {
    const scanner = new NucleiScanner({ targetUrl: target.url });
    const ok = await scanner.available().catch(() => false);
    if (!ok) {
      return { raw: [], warnings: ["nuclei: binary unavailable, live DAST skipped"], toolsUsed: [] };
    }
    const res = await scanner.attack(signal);
    return { raw: res.raw, warnings: res.warnings, toolsUsed: res.raw.length > 0 ? ["nuclei"] : [] };
  } finally {
    killLiveTarget(target);
  }
}
