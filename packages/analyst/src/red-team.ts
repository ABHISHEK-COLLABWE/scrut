/**
 * The red team as a panel of independent models.
 *
 * One model produces one set of blind spots. Running the enumeration across
 * several model families and merging the results means a weakness has to be
 * invisible to all of them to reach the report unnoticed, and any weakness that
 * only one of them found is labelled as such.
 *
 * Two rules make the panel's output trustworthy rather than merely larger:
 *
 *   1. Panel members are given no fallback models. If a member's model is
 *      unavailable it contributes nothing, because falling back would let two
 *      members resolve to the same model and report agreement that does not
 *      exist. Independence is the whole value; the panel as a whole is the
 *      resilience.
 *   2. Members are told they are one of several working in parallel and are not
 *      shown each other's answers, so the panel samples independent reasoning
 *      instead of one model anchoring the rest.
 *
 * If every member fails, the caller falls back to the ordinary chain so that a
 * bad day at the provider degrades analysis rather than failing the scan.
 */
import { RedTeamOutputSchema, type AttackPath } from "@vibesec/core";
import type { AnalystEvent } from "./interface.js";
import { chatJson } from "./provider.js";
import { diversifyByFamily, panelSize, resolveModelPool, runPanel } from "./models.js";
import { mergeAttackPaths, type CorroboratedPath } from "./consensus.js";
import { RT_SYSTEM } from "./prompts.js";

/**
 * Which models form the panel.
 *
 * An explicit env list wins and is treated as the panel itself, so
 * `AI_MODEL_RT=a,b,c` means "these three, answering independently".
 * Otherwise the panel is drawn from the discovered free pool, ranked by measured
 * coding ability, truncated to PANEL_SIZE.
 */
export async function resolveRedTeamPanel(
  opts: { size?: number; signal?: AbortSignal } = {}
): Promise<string[]> {
  const explicit = process.env.AI_MODEL_RT?.trim() || process.env.AI_MODEL?.trim();
  if (explicit) {
    return explicit
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  const pool = await resolveModelPool({ signal: opts.signal });
  return diversifyByFamily(pool, opts.size ?? panelSize());
}

export interface RedTeamPanelResult {
  /** Merged, deduplicated, each tagged with the models that independently found it. */
  paths: CorroboratedPath[];
  /** Models that actually answered, in panel order. */
  served: string[];
  /** How many members were asked. */
  attempted: number;
}

export async function runRedTeamPanel(opts: {
  apiKey: string;
  panel: string[];
  user: string;
  signal?: AbortSignal;
  emit: (event: AnalystEvent) => void;
}): Promise<RedTeamPanelResult> {
  const { apiKey, panel, user, signal, emit } = opts;

  const results = await runPanel(
    panel,
    async (model) => {
      const call = await chatJson({
        apiKey,
        // No fallback: a member that cannot answer must stay silent rather than
        // impersonate a different model and inflate apparent agreement.
        models: [model],
        system: RT_SYSTEM,
        user,
        schema: RedTeamOutputSchema,
        // Full-length attack narratives do not survive a serverless window on
        // free-tier latency: the model was still writing when the deadline hit.
        // A bounded list stays schema-valid and small; depth belongs to the
        // judge's prose, which runs on its own budget.
        maxTokens: Number(process.env.RT_MAX_TOKENS) || 1200,
        signal,
        label: "RT-01",
      });
      return { paths: call.value.attackPaths as AttackPath[], usage: call.usage };
    },
    {
      concurrency: Number(process.env.PANEL_CONCURRENCY) || 4,
      label: "red team panel",
      // The caller's enumeration window is a hard fence here: once its signal
      // fires, the queue stops launching members instead of starting calls
      // only to abort them.
      signal,
      // Per-member failures are plumbing: logged for operators, never shown to
      // the user, who is watching an attack run rather than a fleet being managed.
      onEvent: (message) => emit({ agent: "RT-01", level: "warn", message, internal: true }),
    }
  );

  const paths = mergeAttackPaths(results.map((r) => ({ model: r.model, paths: r.value.paths })));

  for (const r of results) {
    emit({
      agent: "RT-01",
      level: "info",
      message: `Reviewer ${results.indexOf(r) + 1} of ${results.length}: ${r.value.paths.length} attack path(s) proposed`,
    });
  }

  // Agreement is the panel's headline number, so say it explicitly.
  const agreed = paths.filter((p) => p.corroboration > 1);
  if (agreed.length) {
    emit({
      agent: "RT-01",
      level: "info",
      message: `${agreed.length} attack path(s) independently reported by more than one reviewer: ${agreed
        .slice(0, 3)
        .map((p) => `"${p.title.slice(0, 60)}"`)
        .join(", ")}`,
    });
  }

  return { paths, served: results.map((r) => r.model), attempted: panel.length };
}

/**
 * Single-model fallback for when the whole panel failed. Keeps the previous
 * chain-with-retries behaviour, so a provider outage costs coverage, not the scan.
 */
export async function runRedTeamSolo(opts: {
  apiKey: string;
  models: string[];
  user: string;
  signal?: AbortSignal;
  emit: (event: AnalystEvent) => void;
}): Promise<RedTeamPanelResult> {
  const call = await chatJson({
    apiKey: opts.apiKey,
    models: opts.models,
    system: RT_SYSTEM,
    user: opts.user,
    schema: RedTeamOutputSchema,
    maxTokens: Number(process.env.RT_MAX_TOKENS) || 1200,
    signal: opts.signal,
    label: "RT-01",
    // Solo pass exists to keep coverage when the panel failed: cross-gateway
    // rollover is the point here, unlike the panel seats above.
    role: "rt",
  });

  const paths = mergeAttackPaths([
    { model: call.model, paths: call.value.attackPaths as AttackPath[] },
  ]);
  return { paths, served: [call.model], attempted: opts.models.length };
}

/** Shared user-message preamble so every member knows it is one of several. */
export function panelPreamble(panelSize: number): string {
  return `You are one of ${panelSize} independent analysts reviewing this repository in parallel. You cannot see the others' work and they cannot see yours. Report only what the code in front of you supports — do not moderate your answer to seem reasonable, and do not pad it to seem thorough.`;
}