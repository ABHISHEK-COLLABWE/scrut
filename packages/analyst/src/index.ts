import { OpenRouterAnalyst } from "./pipeline.js";
import { HeuristicAnalyst } from "./pipeline.js";
import { BuddyAgentAnalyst } from "./buddy-agent.js";
import type { Analyst } from "./interface.js";
import { DEFAULT_MODEL_CHAIN, makeChainResolver } from "./openrouter.js";
import { panelSize } from "./models.js";

export type { Analyst, AnalystContext, AnalystResult, AnalystEvent } from "./interface.js";
export { OpenRouterAnalyst, HeuristicAnalyst } from "./pipeline.js";
export { BuddyAgentAnalyst } from "./buddy-agent.js";
export {
  extractJson,
  OpenRouterError,
  usageNote,
  fetchKeyStatus,
  DEFAULT_MODEL_CHAIN,
  makeChainResolver,
  resetModelCooldowns,
} from "./openrouter.js";
export type { ChatJsonResult, KeyStatus, ModelListing, Role } from "./openrouter.js";
export {
  clearModelCache,
  diversifyByFamily,
  familyOf,
  listFreeModels,
  panelDiversity,
  panelSize,
  resolveModelPool,
  selectFreeModels,
  surveyFreeModels,
} from "./models.js";
export type { ModelInfo, ModelSurvey, PanelDiversity, RejectionReason } from "./models.js";
export {
  attachCorroboration,
  corroborationNote,
  isSameIssue,
  mergeAttackPaths,
  panelSeverity,
  titleSimilarity,
} from "./consensus.js";
export type { CorroboratedPath } from "./consensus.js";
export { resolveRedTeamPanel, runRedTeamPanel } from "./red-team.js";

/**
 * Pick the analyst implementation from env:
 * - ANALYST_MODE=buddy (default when a key exists): HackingBuddyGPT-style agentic pentest
 * - ANALYST_MODE=pipeline: the original RT/BT/Judge single-pass pipeline
 * - no key: offline heuristics
 *
 * Note what is deliberately absent: a hardcoded fallback model id. The previous
 * version of this file defaulted to `google/gemini-2.0-flash-001`, which has
 * since been retired, so the first person to configure a key would have found
 * every scan failing. The model chain now lives in one place (openrouter.ts),
 * where every id is checked against the live catalogue, and a missing model
 * degrades to the next entry instead of killing the scan.
 */
export function createAnalystFromEnv(): Analyst {
  const key = process.env.OPENROUTER_API_KEY?.trim();
  const mode = process.env.ANALYST_MODE?.trim() || "buddy";
  if (!key) return new HeuristicAnalyst();
  // Constructors still accept an explicit model (or chain), but normally the
  // per-role env vars are resolved lazily inside the chain resolver so that a
  // cached analyst instance cannot pin a stale model for the process lifetime.
  const override = process.env.OPENROUTER_MODEL?.trim() || undefined;
  if (mode === "pipeline") return new OpenRouterAnalyst(key, override);
  return new BuddyAgentAnalyst(key, override);
}

/** Human-readable summary of what the AI layer will do, for logs and health checks. */
export function describeAnalystConfig(): {
  mode: string;
  configured: boolean;
  panelSize: number;
  panel: string[];
  chains: Record<string, string[]>;
} {
  const key = Boolean(process.env.OPENROUTER_API_KEY?.trim());
  const chain = makeChainResolver(process.env.OPENROUTER_MODEL?.trim() || undefined);
  const explicit = process.env.OPENROUTER_MODEL_RT?.trim() || process.env.OPENROUTER_MODEL?.trim();
  // Synchronous view only: the discovered pool needs a network call, so health
  // reports the configured chain and the panel size, not the live pool contents.
  const panel = explicit
    ? explicit.split(",").map((s) => s.trim()).filter(Boolean)
    : DEFAULT_MODEL_CHAIN.slice(0, panelSize());
  return {
    mode: key ? process.env.ANALYST_MODE?.trim() || "buddy" : "heuristic (no OPENROUTER_API_KEY)",
    configured: key,
    panelSize: panel.length,
    panel,
    chains: {
      recon: chain("recon"),
      rt: chain("rt"),
      bt: chain("bt"),
      judge: chain("judge"),
    },
  };
}

export { DEFAULT_MODEL_CHAIN as defaultModelChain };
