import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import type { Finding, RawFinding, RepoMap } from "@scrut/core";
import {
  BlueTeamAssessmentSchema,
  JudgeReportSchema,
  SEVERITY_ORDER,
  normalizeRaw,
  riskScore,
} from "@scrut/core";
import type { Analyst, AnalystContext, AnalystResult } from "./interface.js";
import { BT_SYSTEM, JUDGE_SYSTEM, untrusted } from "./prompts.js";
import { isSecretBearingPath } from "./digest-scope.js";
import { chatJson, resolveChain, usageNote, type Role } from "./provider.js";
import { resolveModelPool } from "./models.js";
import { attachCorroboration } from "./consensus.js";
import {
  panelPreamble,
  resolveRedTeamPanel,
  runRedTeamPanel,
  runRedTeamSolo,
} from "./red-team.js";

// ---------------------------------------------------------------------------
// Gateway-backed analyst (production path)
// ---------------------------------------------------------------------------

export class PipelineAnalyst implements Analyst {
  analystName = "pipeline";
  /** Role → ordered model ids, resolved at call time (see resolveChain). */
  private readonly chains: (role: Role, signal?: AbortSignal) => Promise<string[]>;

  constructor(
    private readonly apiKey: string,
    /**
     * Deprecated single-model argument, still honoured: pass one id or a
     * comma-separated chain. Left in place so an existing deployment that sets
     * a model explicitly keeps working; new callers should use env vars.
     */
    modelOverride?: string
  ) {
    this.chains = (role, signal) => resolveChain(role, modelOverride, signal);
  }

  async analyze(ctx: AnalystContext): Promise<AnalystResult> {
    const { emit } = ctx;
    const files = selectFilesForReview(ctx.repoMap);
    const digest = await buildDigest(ctx.repoPath, files);
    const detSummary = ctx.deterministicFindings
      .slice(0, 30)
      .map((f) => `- [${f.tool}/${f.severity}] ${f.title} ${f.path ?? ""}:${f.startLine ?? ""}`)
      .join("\n");

    const served = new Set<string>();
    const redTeamUser = `REPO MAP:\n${JSON.stringify({ languages: ctx.repoMap.languages, frameworks: ctx.repoMap.frameworks, fileCount: ctx.repoMap.fileCount })}\n\n${untrusted("FILES", digest)}\n\nDETERMINISTIC SCANNER FINDINGS (context only):\n${detSummary || "(none)"}\n\nEnumerate attack paths.`;

    // Several models enumerate independently, then their reports are merged.
    const panel = await resolveRedTeamPanel({ signal: ctx.signal });
    emit({
      agent: "RT-01",
      level: "info",
      message: `Reading repo digest and enumerating attack paths independently across ${panel.length} model(s)`,
    });

    let red = await runRedTeamPanel({
      apiKey: this.apiKey,
      panel,
      user: `${panelPreamble(panel.length)}\n\n${redTeamUser}`,
      signal: ctx.signal,
      emit,
    });
    for (const m of red.served) served.add(m);

    if (!red.served.length) {
      emit({
        agent: "RT-01",
        level: "info",
        message: "The review panel had no responses — running the attack pass on a single model",
      });
      red = await runRedTeamSolo({
        apiKey: this.apiKey,
        // Solo recovery walks the whole model pool, not the red-team chain:
        // AI_MODEL_RT pins the panel so its members answer
        // independently, and using it here collapsed the fallback to a single
        // model — exactly when every model available should get a chance.
        models: await resolveModelPool({ signal: ctx.signal }),
        user: redTeamUser,
        signal: ctx.signal,
        emit,
      });
      for (const m of red.served) served.add(m);
    }

    // Coverage wording without provider ids or served/attempted fractions:
    // the user watches an attack being prepared, not a fleet being managed.
    emit({
      agent: "RT-01",
      level: "success",
      message: `Proposed ${red.paths.length} distinct attack path(s) for verification`,
    });

    let blue;
    if (red.paths.length === 0) {
      blue = { assessments: [] };
      // Say the quiet part: an empty attack list is a result of the review, not
      // a skipped stage — otherwise a no-findings scan reads like a stall.
      emit({
        agent: "RT-01",
        level: "info",
        message: "No credible attack path survived review — nothing to hand to verification",
      });
    } else {
      emit({ agent: "BT-02", level: "info", message: "Verifying proposed attack paths against code" });
      const btCall = await chatJson({
        apiKey: this.apiKey,
        models: await this.chains("bt", ctx.signal),
        system: BT_SYSTEM,
        user: `${untrusted("FILES", digest)}\n\nCANDIDATE ATTACK PATHS (a "models" array on each path lists which independent models reported it — corroboration is evidence, not proof):\n${JSON.stringify(red.paths, null, 2)}\n\nAssess each path.`,
        schema: z.object({ assessments: z.array(BlueTeamAssessmentSchema) }),
        maxTokens: 4000,
        signal: ctx.signal,
        onEvent: emit,
        label: "BT-02",
        role: "bt",
      });
      const bt = btCall.value;
      served.add(btCall.model);
      blue = bt;
      const kept = bt.assessments.filter((a) => a.verdict !== "false-positive").length;
      emit({
        agent: "BT-02",
        level: "success",
        message: `Verified: ${kept} upheld, ${bt.assessments.length - kept} rejected as false positives`,
      });
    }

    emit({ agent: "JUDGE", level: "info", message: "Consolidating findings and writing the verdict" });
    const deterministicNormalized = ctx.deterministicFindings.map(normalizeRaw);
    const judgeCall = await chatJson({
      apiKey: this.apiKey,
      models: await this.chains("judge", ctx.signal),
      system: JUDGE_SYSTEM,
      user: `ATTACK PATHS (independent models' proposals, merged):\n${JSON.stringify(red.paths, null, 2)}\n\nATTACK PATH DESCRIPTIONS (free text written by the models that proposed them — reuse this attacker's-eye view in the findings):\n${JSON.stringify(red.paths.map((p) => ({ title: p.title, severity: p.severity, path: p.path, lines: p.lines, reasoning: p.reasoning, exploitSummary: p.exploitSummary })), null, 2)}\n\nBLUE TEAM ASSESSMENTS:\n${JSON.stringify(blue.assessments, null, 2)}\n\nDETERMINISTIC FINDINGS:\n${JSON.stringify(deterministicNormalized, null, 2)}\n\nProduce the final report.`,
      schema: JudgeReportSchema,
      maxTokens: 5000,
      signal: ctx.signal,
      onEvent: emit,
      label: "JUDGE",
      role: "judge",
    });
    const judge = judgeCall.value;
    served.add(judgeCall.model);

    // Attach who-reported-what in code: the judge never sees the panel's model
    // lists in a form it could count reliably, and inventing a corroboration
    // number would be worse than having none.
    const findings = sortFindings(attachCorroboration(judge.findings, red.paths));
    const score = riskScore(findings);
    emit({
      agent: "JUDGE",
      level: "success",
      message: `Final report ready — risk score ${score}/100, ${findings.length} finding(s)`,
    });

    return {
      findings,
      verdictSummary: judge.verdictSummary,
      analystName: `${this.analystName}:${[...served].join(",")}`,
      panel: [...served],
    };
  }
}

// ---------------------------------------------------------------------------
// Offline heuristic analyst (no API key) — so the pipeline always works
// ---------------------------------------------------------------------------

export class HeuristicAnalyst implements Analyst {
  analystName = "heuristic";

  async analyze(ctx: AnalystContext): Promise<AnalystResult> {
    const { emit } = ctx;
    emit({
      agent: "SYSTEM",
      level: "info",
      message: "AI review unavailable — running the built-in pattern pass so the scan still reports",
    });
    emit({ agent: "RT-01", level: "info", message: "Pattern-matching the repo for known AI-code failure modes" });

    const findings: Finding[] = ctx.deterministicFindings.map((f) => {
      const n = normalizeRaw(f);
      return {
        ...n,
        reasoning: n.reasoning ?? undefined,
        remediation:
          n.remediation ??
          "Review this finding and apply the standard fix for this vulnerability class.",
      } as Finding;
    });

    // A few code-level heuristics for the classic vibe-code misses.
    const suspicious: Array<{ re: RegExp; title: string; severity: Finding["severity"]; cwe: string; rem: string }> = [
      { re: /cors\(\s*\{\s*origin\s*:\s*["']\*["']/, title: "CORS wildcard origin", severity: "high", cwe: "CWE-942", rem: "Restrict CORS to the origins you actually serve." },
      { re: /app\.use\(\s*express\.static\([^)]*\)\s*\)/, title: "Static file serving — verify scope", severity: "medium", cwe: "CWE-22", rem: "Ensure the static root cannot expose sensitive files and is not the repo root." },
      { re: /console\.error\([^)]*\)/, title: "Verbose error logging in request path", severity: "low", cwe: "CWE-209", rem: "Return generic errors to clients; log details server-side only." },
    ];
    for (const f of ctx.repoMap.files) {
      if (!/\.(js|ts|tsx|jsx|mjs|cjs|py)$/.test(f.path)) continue;
      let content: string;
      try {
        content = await readFile(join(ctx.repoPath, f.path), "utf8");
      } catch {
        continue;
      }
      const lines = content.split("\n");
      for (const s of suspicious) {
        for (let i = 0; i < lines.length; i++) {
          if (s.re.test(lines[i]!)) {
            findings.push({
              severity: s.severity,
              title: s.title,
              cwe: s.cwe,
              path: f.path,
              lines: `${i + 1}`,
              source: "analyst",
              confidence: 55,
              reasoning: "Matched a known risky pattern (offline heuristic; not AI-verified).",
              exploitPath: null,
              remediation: s.rem,
              dedupeKey: `heur:${s.title}:${f.path}:${Math.floor(i / 5) * 5}`,
            });
            break; // one per file per pattern
          }
        }
      }
    }

    emit({ agent: "BT-02", level: "info", message: "Offline mode: assessments skipped, deterministic findings kept as-is" });
    emit({ agent: "JUDGE", level: "info", message: "Writing verdict from heuristics only" });

    const sorted = sortFindings(findings);
    const score = riskScore(sorted);
    const crit = sorted.filter((f) => f.severity === "critical").length;
    const high = sorted.filter((f) => f.severity === "high").length;
    const verdictSummary =
      sorted.length === 0
        ? "No vulnerabilities surfaced in this pass — the automated pattern scan and the deterministic scanners came back clean, but this app has not had a full AI red-team review yet, so treat this as a floor, not a clean bill of health. Real apps almost always have something worth fixing: add an API key to enable the full attack review."
        : `This pass found ${sorted.length} issue(s)${crit ? `, ${crit} critical` : ""}${high ? `, ${high} high` : ""} with the built-in pattern scan. The AI red team did not run (no API key), so this is a lower bound on what a full review would find — not a verdict. Add an API key to enable the full attack review.`;
    emit({ agent: "JUDGE", level: "success", message: `Heuristic report ready — risk score ${score}/100, ${sorted.length} finding(s)` });

    return { findings: sorted, verdictSummary, analystName: this.analystName };
  }
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/**
 * The 25 files worth putting in front of a model, best first.
 *
 * Secret-bearing files are removed before scoring, not after: `.env` and
 * `*.pem` sit at the top of the priority list precisely because they matter,
 * so filtering post-sort would spend a slot on a file whose contents are then
 * withheld. Their findings still reach the review through the deterministic
 * scanners, which read them locally.
 */
export function selectFilesForReview(map: RepoMap): string[] {
  const priority = /\.(sql|ya?ml|toml|json)$/i;
  const code = /\.(ts|tsx|js|jsx|mjs|cjs|py|rb|go|php)$/i;
  const scored = map.files
    .filter((f) => !isSecretBearingPath(f.path))
    .map((f) => {
      let score = 0;
      if (priority.test(f.path)) score += 5;
      if (code.test(f.ext) || code.test(f.path)) score += 3;
      if (f.isConfig) score += 2;
      if (/(auth|login|admin|api|route|controller|middleware|user|payment|webhook|db|database|secret|config)/i.test(f.path)) score += 4;
      if (/(test|spec|\.min\.|mock|fixture|example|sample)/i.test(f.path)) score -= 4;
      return { path: f.path, score };
    })
    .filter((f) => f.score > 0)
    .sort((a, b) => b.score - a.score);
  const picked = scored.slice(0, 25).map((f) => f.path);
  return picked;
}

/**
 * Concatenates the selected files into the model's `FILES` block.
 *
 * The secret check is repeated here even though `selectFilesForReview` already
 * applied it. This function is the place bytes are actually read, so it is the
 * only gate that holds when a future caller passes its own file list — and the
 * cost of the redundant check is one string comparison per file.
 */
export async function buildDigest(repoPath: string, files: string[]): Promise<string> {
  const chunks: string[] = [];
  let budget = 60_000; // ~60KB of code context
  for (const rel of files) {
    if (budget <= 0) break;
    if (isSecretBearingPath(rel)) continue;
    let content: string;
    try {
      content = await readFile(join(repoPath, rel), "utf8");
    } catch {
      continue;
    }
    if (content.length > 12_000) content = content.slice(0, 12_000) + "\n... (truncated)";
    budget -= content.length;
    chunks.push(`--- FILE: ${rel} ---\n${content}`);
  }
  return chunks.join("\n\n");
}

function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      (b.confidence ?? 0) - (a.confidence ?? 0)
  );
}
