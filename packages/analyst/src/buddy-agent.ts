import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import { z } from "zod";
import type { Finding, RepoMap } from "@scrut/core";
import {
  BlueTeamAssessmentSchema,
  JudgeReportSchema,
  SEVERITY_ORDER,
  isBlockedHostname,
  isPrivateIp,
  normalizeRaw,
  riskScore,
} from "@scrut/core";
import type { Analyst, AnalystContext, AnalystResult } from "./interface.js";
import { BT_SYSTEM, JUDGE_SYSTEM, buddySystem, untrusted } from "./prompts.js";
import { isSecretBearingPath } from "./digest-scope.js";
import { chatJson, resolveChain, type Role } from "./provider.js";
import { resolveModelPool } from "./models.js";
import { attachCorroboration } from "./consensus.js";
import {
  panelPreamble,
  resolveRedTeamPanel,
  runRedTeamPanel,
  runRedTeamSolo,
} from "./red-team.js";

// ---------------------------------------------------------------------------
// BuddyAgent — a HackingBuddyGPT-style autonomous pentest loop.
// The LLM chooses from REAL tools each turn: list/grep the repo, entropy-scan
// for secrets, enumerate routes, and (when ENABLE_LIVE_DAST=1 and the app
// boots) send live HTTP requests to the running target. Apache-2.0 project
// HackingBuddyGPT inspired the loop design; this is our own lean impl so the
// pipeline owns the sandbox and safety rails.
// ---------------------------------------------------------------------------

/**
 * Recon turns before the loop is forced to wrap up.
 *
 * Configurable because it is the single biggest lever on API spend: a scan costs
 * (turns + 3) model calls, and free-tier allowances are per account, not per
 * scan. Dropping this to 4 takes a scan from ~11 calls to ~7 without losing the
 * RT/BT/judge stages, which are the ones that produce the report.
 */
const MAX_TURNS = Math.min(Math.max(Number(process.env.BUDDY_MAX_TURNS) || 8, 1), 20);

const AgentStepSchema = z.object({
  thought: z.string().max(400),
  tool: z.enum(["list_files", "read_file", "grep", "entropy_secrets", "enumerate_routes", "http_probe", "finish"]),
  args: z.record(z.string(), z.string()).default({}),
});
type AgentStep = z.infer<typeof AgentStepSchema>;

export class BuddyAgentAnalyst implements Analyst {
  analystName = "buddy-agent";
  /** Role → ordered model ids, resolved at call time (see resolveChain). */
  private readonly chains: (role: Role, signal?: AbortSignal) => Promise<string[]>;

  constructor(
    private readonly apiKey: string,
    /** Deprecated single-model argument, still honoured — see PipelineAnalyst. */
    modelOverride?: string
  ) {
    this.chains = (role, signal) => resolveChain(role, modelOverride, signal);
  }

  async analyze(ctx: AnalystContext): Promise<AnalystResult> {
    const { emit, repoPath, repoMap } = ctx;
    // Recon models resolved at call time so the online line reflects what will
    // actually run, then kept for the operator console — the user transcript
    // gets the posture, not the provider ids.
    const reconChain = await resolveChain("recon", undefined, ctx.signal);
    console.info(
      `[buddy-agent] recon chain: ${reconChain.join(", ")}, max ${MAX_TURNS} turns (≈${MAX_TURNS + 3} model calls per scan)`
    );
    emit({
      agent: "SYSTEM",
      level: "info",
      message: `Autonomous attack loop online — up to ${MAX_TURNS} recon turns, then a multi-model attack review. Scanning for the ways in, not the ways out.`,
    });
    const served = new Set<string>();

    // Live target: an explicitly supplied public URL wins; otherwise fall back
    // to booting the archive locally when live DAST is enabled.
    let targetUrl: string | null = ctx.targetUrl?.trim() || null;
    if (targetUrl) {
      emit({ agent: "RT-01", level: "info", message: `remote target accepted — probing ${targetUrl}` });
    } else if (process.env.ENABLE_LIVE_DAST === "1") {
      try {
        const { bootLiveTarget, killLiveTarget } = await import("@scrut/scanners");
        const t = await bootLiveTarget(repoPath);
        if (t) {
          targetUrl = t.url;
          emit({ agent: "RT-01", level: "info", message: `live target up at ${t.url} (${t.kind}) — HTTP probing enabled` });
          ctx.signal?.addEventListener("abort", () => killLiveTarget(t), { once: true });
        } else {
          emit({ agent: "RT-01", level: "info", message: "app type not bootable — static attack mode only" });
        }
      } catch {
        emit({ agent: "RT-01", level: "warn", message: "live DAST unavailable — static attack mode only" });
      }
    }

    // Agent memory
    const toolLog: string[] = [];
    const filesSeen = new Set<string>(repoMap.files.map((f) => f.path));

    // ---- Agentic loop ----
    // A turn's model error must not end the review. Recon is a best-effort
    // phase: whatever the provider could not answer is a lost turn, and the
    // exploit enumeration, verification and judge — the stages that actually
    // produce the report — still run. (Observed on a real scan: one provider
    // rejection at recon turn 5 aborted the whole analyst, so the report
    // shipped with scanner findings only and no model-written context.)
    for (let turn = 1; turn <= MAX_TURNS; turn++) {
      if (ctx.signal?.aborted) break;
      let step: AgentStep;
      try {
        step = await chatJson({
          apiKey: this.apiKey,
          models: reconChain,
          system: buddySystem(MAX_TURNS),
          user: this.renderState(repoMap, targetUrl, toolLog),
          schema: AgentStepSchema,
          maxTokens: 500,
          signal: ctx.signal,
          onEvent: ctx.emit,
          label: "RT-01",
          role: "recon",
        }).then((r) => {
          served.add(r.model);
          return r.value;
        });
      } catch (err) {
        if (ctx.signal?.aborted) break;
        // A user cancellation is a stop, not a degrade. Anything else is a
        // lost recon turn: log it honestly, keep the recon collected so far,
        // and hand the enumeration the evidence that was already gathered.
        emit({ agent: "RT-01", level: "warn", message: `recon turn ${turn} failed — continuing the review with the recon collected so far` });
        console.warn(`[buddy-agent] recon turn ${turn} failed: ${String(err instanceof Error ? err.message : err).slice(0, 300)}`);
        break;
      }

      emit({ agent: "RT-01", level: "info", message: `turn ${turn}: ${step.thought.slice(0, 140)}` });

      if (step.tool === "finish") {
        emit({ agent: "RT-01", level: "success", message: "recon complete — moving to exploit enumeration" });
        break;
      }

      const result = await runTool(step.tool, step.args ?? {}, { repoPath, repoMap, targetUrl, filesSeen });
      toolLog.push(...result.log);
      for (const l of result.log.slice(0, 6)) {
        emit({ agent: "RT-01", level: "info", message: `  ${l.slice(0, 160)}` });
      }
    }

    // ---- Exploit enumeration (RT), fanned out across a panel ----
    // Phase windows: the caller's total budget is divided so no phase can eat
    // another's share. Enumeration gets 40%, verification 35%; the judge runs
    // on the global signal, i.e. whatever remains (early finishers donate
    // their savings forward, late ones are fenced). Measured on prod: a 43s
    // enumeration inside one shared 45s signal released a ~2s verification —
    // the run then "hit its time budget" and confirmed 0 paths. The global
    // signal still fences everything; these are reservations, not extensions.
    const rtWindowMs = ctx.budgetMs ? Math.floor(ctx.budgetMs * 0.4) : undefined;
    const rtSignal =
      rtWindowMs !== undefined
        ? AbortSignal.any([ctx.signal, AbortSignal.timeout(rtWindowMs)].filter((s): s is AbortSignal => s !== undefined))
        : ctx.signal;
    const redTeamUser = `${untrusted("RECON_LOG", toolLog.slice(0, 120).join("\n") || "(no tools run)")}\n\nREPO MAP:\n${JSON.stringify({ languages: repoMap.languages, frameworks: repoMap.frameworks, fileCount: repoMap.fileCount })}\n\nDETERMINISTIC FINDINGS:\n${ctx.deterministicFindings.slice(0, 30).map((f) => `- [${f.tool}/${f.severity}] ${f.title} ${f.path ?? ""}:${f.startLine ?? ""}`).join("\n") || "(none)"}\n\nEnumerate concrete attack paths grounded in the recon.`;
    const panel = await resolveRedTeamPanel({ signal: rtSignal });
    emit({
      agent: "RT-01",
      level: "info",
      message: `Enumerating attack paths across ${panel.length} independent model(s)`,
    });
    let red = await runRedTeamPanel({
      apiKey: this.apiKey,
      panel,
      user: `${panelPreamble(panel.length)}\n\n${redTeamUser}`,
      signal: rtSignal,
      emit: ctx.emit,
    });
    for (const m of red.served) served.add(m);
    if (!red.served.length) {
      emit({ agent: "RT-01", level: "info", message: "The review panel had no responses — running the attack pass on a single model" });
      try {
        red = await runRedTeamSolo({
          apiKey: this.apiKey,
          // Solo recovery runs on the GLOBAL signal, not the closed enumeration
          // window: by the time the fallback fires the window is usually spent,
          // and a solo call with an already-aborted signal just fails silently.
          models: await resolveModelPool({ signal: ctx.signal }),
          user: redTeamUser,
          signal: ctx.signal,
          emit: ctx.emit,
        });
      } catch (err) {
        // Solo recovery failing has the same consequence as the whole panel
        // failing: an empty enumeration, not a dead phase. The judge still runs
        // and can shape a verdict from the deterministic evidence in front of
        // it; throwing here would throw away every successful model call that
        // preceded the failure.
        emit({ agent: "RT-01", level: "warn", message: "The single-model attack pass also failed — enumerating no attack paths this run" });
        console.warn(`[buddy-agent] solo RT fallback failed: ${String(err instanceof Error ? err.message : err).slice(0, 300)}`);
        red = { paths: [], served: [], attempted: 0 };
      }
      for (const m of red.served) served.add(m);
    }
    emit({
      agent: "RT-01",
      level: "success",
      message: `Proposed ${red.paths.length} distinct attack path(s) for verification`,
    });

    // ---- Verification (BT) ----
    // Its own window, counted from NOW (not from the run's start), so a slow
    // enumeration leaves verification a real share instead of the leftovers.
    const btWindowMs = ctx.budgetMs ? Math.floor(ctx.budgetMs * 0.35) : undefined;
    const btSignal =
      btWindowMs !== undefined
        ? AbortSignal.any([ctx.signal, AbortSignal.timeout(btWindowMs)].filter((s): s is AbortSignal => s !== undefined))
        : ctx.signal;
    let blue: { assessments: z.infer<typeof BlueTeamAssessmentSchema>[] } = { assessments: [] };
    if (red.paths.length > 0) {
      emit({ agent: "BT-02", level: "info", message: "adversarially verifying each proposed path" });
      const btCall = await chatJson({
        apiKey: this.apiKey,
        models: await this.chains("bt", ctx.signal),
        system: BT_SYSTEM,
        user: `${untrusted("RECON_LOG", toolLog.slice(0, 120).join("\n"))}\n\nCANDIDATE ATTACK PATHS (a "models" array on each path lists which independent models reported it — corroboration is evidence, not proof):\n${JSON.stringify(red.paths, null, 2)}\n\nAssess each path — try to refute it.`,
        schema: z.object({ assessments: z.array(BlueTeamAssessmentSchema) }),
        maxTokens: 4000,
        signal: btSignal,
        onEvent: ctx.emit,
        label: "BT-02",
        role: "bt",
      });
      blue = btCall.value;
      served.add(btCall.model);
      const kept = blue.assessments.filter((a) => a.verdict !== "false-positive").length;
      emit({
        agent: "BT-02",
        level: "success",
        message: `${kept} upheld, ${blue.assessments.length - kept} rejected as false positives`,
      });
    }

    // ---- Judge ----
    emit({ agent: "JUDGE", level: "info", message: "consolidating into the final verdict" });
    const deterministicNormalized = ctx.deterministicFindings.map(normalizeRaw);
    const judgeCall = await chatJson({
      apiKey: this.apiKey,
      models: await this.chains("judge", ctx.signal),
      system: JUDGE_SYSTEM,
      user: `ATTACK PATHS (independent models' proposals, merged):\n${JSON.stringify(red.paths, null, 2)}\n\nATTACK PATH DESCRIPTIONS (free text written by the models that proposed them — reuse this attacker's-eye view in the findings):\n${JSON.stringify(red.paths.map((p) => ({ title: p.title, severity: p.severity, path: p.path, lines: p.lines, reasoning: p.reasoning, exploitSummary: p.exploitSummary })), null, 2)}\n\nBLUE TEAM ASSESSMENTS:\n${JSON.stringify(blue.assessments, null, 2)}\n\nDETERMINISTIC FINDINGS:\n${JSON.stringify(deterministicNormalized, null, 2)}\n\nProduce the final report.`,
      schema: JudgeReportSchema,
      maxTokens: 5000,
      signal: ctx.signal,
      onEvent: ctx.emit,
      label: "JUDGE",
      role: "judge",
    });
    const judge = judgeCall.value;
    served.add(judgeCall.model);

    // Attach who-reported-what in code rather than asking the judge to count it.
    const findings = sortFindings(attachCorroboration(judge.findings, red.paths));
    const score = riskScore(findings);
    emit({
      agent: "JUDGE",
      level: "success",
      message: `buddy-agent verdict ready — risk ${score}/100, ${findings.length} finding(s)`,
    });

    return {
      findings,
      verdictSummary: judge.verdictSummary,
      analystName: `buddy-agent:${[...served].join(",")}`,
      panel: [...served],
    };
  }

  private renderState(repoMap: RepoMap, targetUrl: string | null, toolLog: string[]): string {
    const recent = toolLog.slice(-40).join("\n") || "(no tool output yet — start with list_files)";
    return [
      `LANGUAGES: ${repoMap.languages.join(", ") || "unknown"}`,
      `FRAMEWORKS: ${repoMap.frameworks.join(", ") || "unknown"}`,
      `FILE COUNT: ${repoMap.fileCount}`,
      targetUrl ? `LIVE TARGET: ${targetUrl} (http_probe available)` : "LIVE TARGET: none (static analysis only)",
      "",
      untrusted("REPO_CONTENT", recent),
      "",
      "Choose the next tool call. finish when you have enough recon for exploit enumeration.",
    ].join("\n");
  }
}

// ---------------------------------------------------------------------------
// Real tools the agent can call
// ---------------------------------------------------------------------------

export interface ToolCtx {
  repoPath: string;
  repoMap: RepoMap;
  targetUrl: string | null;
  filesSeen: Set<string>;
}

export async function runTool(
  tool: AgentStep["tool"],
  args: Record<string, string>,
  ctx: ToolCtx
): Promise<{ log: string[] }> {
  const log: string[] = [];
  try {
    switch (tool) {
      case "list_files": {
        const paths = ctx.repoMap.files.map((f) => f.path);
        const interesting = paths.filter((p) => /(auth|admin|api|route|controller|config|secret|key|token|env|middleware|user|db)/i.test(p)).slice(0, 40);
        log.push(`files(${paths.length}): ${paths.slice(0, 60).join(", ")}`);
        if (interesting.length) log.push(`interesting: ${interesting.join(", ")}`);
        break;
      }
      case "read_file": {
        const rel = args.path ?? "";
        if (!isSafePath(rel) || !ctx.filesSeen.has(rel)) {
          log.push(`read_file: blocked or unknown path ${rel}`);
          break;
        }
        // A credential file's contents never enter the conversation. The
        // offline secret scanner has already read it locally and reported
        // `path:line` in DETERMINISTIC FINDINGS, so the agent can still name
        // the exposure — it just never holds the value it is reporting.
        if (isSecretBearingPath(rel)) {
          log.push(
            `read_file: ${rel} is a credential file — contents withheld. Report it from the secret-scanner findings instead.`
          );
          break;
        }
        const size = ctx.repoMap.files.find((f) => f.path === rel)?.bytes ?? 0;
        if (size > MAX_READ_BYTES) {
          log.push(`read_file: ${rel} is ${Math.round(size / 1024)} KB — too large to read`);
          break;
        }
        const content = await readFile(join(ctx.repoPath, rel), "utf8");
        const trimmed = content.slice(0, 4000);
        log.push(`read_file(${rel}):\n${trimmed}`);
        break;
      }
      case "grep": {
        const needle = (args.pattern ?? "").slice(0, 80);
        if (!needle) { log.push("grep: empty pattern"); break; }
        const re = new RegExp(escapeRegex(needle), "i");
        let hits = 0;
        for (const f of ctx.repoMap.files.slice(0, 300)) {
          // grep returns whole matching lines, so a credential file would come
          // back verbatim — `grep API_KEY` on a `.env` was the shortest path
          // from the repo to the provider. The extension list below used to
          // admit `.env` for exactly this reason.
          if (isSecretBearingPath(f.path)) continue;
          if (!/\.(ts|tsx|js|jsx|mjs|cjs|py|rb|go|php|env|ya?ml|json|toml)$/i.test(f.path)) continue;
          if (f.bytes > MAX_READ_BYTES) continue;
          let content: string;
          try { content = await readFile(join(ctx.repoPath, f.path), "utf8"); } catch { continue; }
          const lines = content.split("\n");
          for (let i = 0; i < lines.length; i++) {
            if (re.test(lines[i]!) && hits < 25) {
              log.push(`grep:${f.path}:${i + 1}: ${lines[i]!.trim().slice(0, 140)}`);
              hits++;
            }
          }
        }
        if (!hits) log.push(`grep: no matches for "${needle}"`);
        break;
      }
      case "entropy_secrets": {
        // Shannon-entropy scan — flags high-entropy strings (likely keys/tokens)
        //
        // The one tool that still reads credential files, deliberately: its
        // output is an 8-character prefix plus a length and an entropy score,
        // which identifies a secret without being usable as one. Withholding
        // them here would remove the only detection for a key no pattern knows.
        let found = 0;
        for (const f of ctx.repoMap.files.slice(0, 300)) {
          if (!/\.(ts|tsx|js|jsx|mjs|cjs|py|rb|go|php|env|ya?ml|json)$/i.test(f.path)) continue;
          if (f.bytes > MAX_READ_BYTES) continue;
          let content: string;
          try { content = await readFile(join(ctx.repoPath, f.path), "utf8"); } catch { continue; }
          const lines = content.split("\n");
          for (let i = 0; i < lines.length; i++) {
            for (const m of lines[i]!.matchAll(/["'`=:\s]([A-Za-z0-9+/_=-]{24,})["'\s]/g)) {
              const tok = m[1]!;
              if (shannon(tok) > 4.2 && !/^[0-9]+$/.test(tok) && found < 12) {
                log.push(`entropy: ${f.path}:${i + 1} len=${tok.length} H=${shannon(tok).toFixed(2)} → ${tok.slice(0, 8)}…`);
                found++;
              }
            }
          }
        }
        if (!found) log.push("entropy: no high-entropy strings found");
        break;
      }
      case "enumerate_routes": {
        const routes: string[] = [];
        for (const f of ctx.repoMap.files.slice(0, 300)) {
          if (!/\.(ts|tsx|js|jsx|mjs|cjs|py)$/i.test(f.path)) continue;
          if (f.bytes > MAX_READ_BYTES) continue;
          let content: string;
          try { content = await readFile(join(ctx.repoPath, f.path), "utf8"); } catch { continue; }
          const lines = content.split("\n");
          for (let i = 0; i < lines.length; i++) {
            const m = lines[i]!.match(/\.(get|post|put|delete|patch|all)\s*\(\s*["'`](\/[^"'`]*)/);
            if (m) routes.push(`${m[1]!.toUpperCase()} ${m[2]} (${f.path}:${i + 1})`);
            const fm = lines[i]!.match(/@(app|router)\.(get|post|put|delete|patch)\s*\(\s*["'](\/[^"']*)/);
            if (fm) routes.push(`${fm[2]!.toUpperCase()} ${fm[3]} (${f.path}:${i + 1})`);
          }
        }
        log.push(routes.length ? `routes(${routes.length}):\n${routes.slice(0, 30).join("\n")}` : "routes: none found");
        break;
      }
      case "http_probe": {
        if (!ctx.targetUrl) { log.push("http_probe: no live target — skipped"); break; }
        const path = args.path ?? "/";
        const method = (args.method ?? "GET").toUpperCase();
        const safe = path.startsWith("/") ? path : `/${path}`;
        // Follow redirects by hand: most real sites 307/302 to a canonical
        // host, and with "manual" every probe would return the same opaque
        // 307. `redirect: "follow"` is not an option — it issues the request
        // to whatever the Location names, so a target answering
        // `Location: http://169.254.169.254/` would be probed from inside our
        // network. Every hop is checked by name AND by resolved address before
        // it is fetched: a lexical check alone lets a public name that
        // resolves privately through.
        let current: URL = new URL(`${ctx.targetUrl}${safe}`);
        let res: Response | null = null;
        let blockedAt: string | null = null;
        for (let hop = 0; hop <= MAX_PROBE_REDIRECTS; hop++) {
          if (!(await isPublicTarget(current))) {
            blockedAt = current.hostname;
            break;
          }
          res = await fetch(current, {
            method,
            redirect: "manual",
            signal: AbortSignal.timeout(4000),
            headers: { "user-agent": "scrut-buddy-agent/0.1" },
          });
          if (res.status < 300 || res.status >= 400) break;
          const location = res.headers.get("location");
          if (!location) break;
          current = new URL(location, current);
        }
        if (blockedAt) {
          log.push(`http_probe: ${method} ${safe} → ${blockedAt} refused (internal address)`);
          break;
        }
        if (!res) {
          log.push(`http_probe: ${method} ${safe} → no response`);
          break;
        }
        const body = (await readSnippet(res, MAX_PROBE_BODY_BYTES))
          .replace(/\s+/g, " ")
          .slice(0, 140);
        log.push(`http_probe: ${method} ${safe} → ${res.status} ${res.headers.get("content-type") ?? ""} | ${body}`);
        break;
      }
      case "finish":
        break;
    }
  } catch (err) {
    log.push(`${tool}: error ${String(err).slice(0, 120)}`);
  }
  return { log };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Redirect hops a probe will follow, each re-validated before it is fetched. */
const MAX_PROBE_REDIRECTS = 3;

/** Bytes of a probe response the agent is shown. A 2 GB body must not be read. */
const MAX_PROBE_BODY_BYTES = 4 * 1024;

/**
 * Largest repo file the agent's read tools will load.
 *
 * `readFile(..., "utf8")` on a 250 MB entry allocates half a gigabyte of
 * string, so a hostile archive could OOM the function through an ordinary
 * grep. Source files of interest are orders of magnitude smaller.
 */
const MAX_READ_BYTES = 1024 * 1024;

/**
 * A host we may send a request to: no blocked name, and every DNS answer is
 * public unicast. Resolution is re-done per hop — the redirect target is the
 * attacker's choice, so its name must be checked no matter who chose the first.
 */
async function isPublicTarget(url: URL): Promise<boolean> {
  if (isBlockedHostname(url.hostname)) return false;
  try {
    const answers = await lookup(url.hostname, { all: true, verbatim: true });
    return answers.length > 0 && answers.every((a) => !isPrivateIp(a.address));
  } catch {
    return false;
  }
}

/** Reads at most `limit` bytes of a response body, then hangs up. */
async function readSnippet(res: Response, limit: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let seen = 0;
  try {
    while (seen < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      const part = seen + value.byteLength > limit ? value.subarray(0, limit - seen) : value;
      chunks.push(part);
      seen += part.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8");
}

function isSafePath(rel: string): boolean {
  if (!rel || rel.includes("..") || rel.startsWith("/") || rel.includes("\\")) return false;
  return true;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function shannon(s: string): number {
  const freq = new Map<string, number>();
  for (const c of s) freq.set(c, (freq.get(c) ?? 0) + 1);
  let h = 0;
  for (const n of freq.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}

function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort(
    (a, b) =>
      SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] ||
      (b.confidence ?? 0) - (a.confidence ?? 0)
  );
}

// Re-export for pipeline convenience
export { riskScore, createHash, randomBytes };
