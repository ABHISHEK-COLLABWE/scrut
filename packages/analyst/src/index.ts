import { PipelineAnalyst } from "./pipeline.js";
import { HeuristicAnalyst } from "./pipeline.js";
import { BuddyAgentAnalyst } from "./buddy-agent.js";
import type { Analyst } from "./interface.js";
import {
  DEFAULT_MODEL_CHAIN,
  gnaniBaseUrl,
  makeChainResolver,
  makeGnaniResolver,
  providerApiKey,
  providerBaseUrl,
} from "./provider.js";
import { panelSize } from "./models.js";

export type { Analyst, AnalystContext, AnalystResult, AnalystEvent } from "./interface.js";
export { PipelineAnalyst, HeuristicAnalyst } from "./pipeline.js";
export { isSecretBearingPath } from "./digest-scope.js";
export { BuddyAgentAnalyst } from "./buddy-agent.js";
export {
  extractJson,
  ProviderError,
  usageNote,
  fetchProviderStatus,
  providerApiKey,
  providerBaseUrl,
  providerConfigured,
  DEFAULT_MODEL_CHAIN,
  gnaniBaseUrl,
  makeChainResolver,
  makeGnaniResolver,
  resetModelCooldowns,
} from "./provider.js";
export type { ChatJsonResult, ModelListing, ProviderStatus, Role } from "./provider.js";
export {
  clearModelCache,
  diversifyByFamily,
  familyOf,
  listAvailableModels,
  panelDiversity,
  panelSize,
  resolveModelPool,
  selectAvailableModels,
  surveyAvailableModels,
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
 * every scan failing. Model selection is now discovery-first (the gateway's
 * `/v1/models`), with an explicit `AI_MODEL` pin for operators who want one.
 */
export function createAnalystFromEnv(): Analyst {
  const key = providerApiKey();
  const mode = process.env.ANALYST_MODE?.trim() || "buddy";
  if (!key) return new HeuristicAnalyst();
  // Constructors still accept an explicit model (or chain), but normally the
  // per-role env vars are resolved lazily inside the chain resolver so that a
  // cached analyst instance cannot pin a stale model for the process lifetime.
  // With a Gnani primary configured the override stays the LEGACY family's —
  // the primary resolves its own `AI_GNANI_MODEL*` pins and roster.
  const override = process.env.AI_MODEL?.trim() || undefined;
  if (mode === "pipeline") return new PipelineAnalyst(key, override);
  return new BuddyAgentAnalyst(key, override);
}

/** Human-readable summary of what the AI layer will do, for logs and health checks. */
export function describeAnalystConfig(): {
  mode: string;
  configured: boolean;
  provider: { baseUrl: string; keyPresent: boolean };
  panelSize: number;
  panel: string[];
  chains: Record<string, string[]>;
} {
  const keyPresent = Boolean(providerApiKey());
  // The health view reports the PRIMARY gateway's chains: with a Gnani key
  // configured, `AI_MODEL` pins describe the fallback leg and must not be
  // displayed as the primary's chain.
  const chain = gnaniBaseUrl()
    ? makeGnaniResolver(undefined)
    : makeChainResolver(process.env.AI_MODEL?.trim() || undefined);
  const explicit = gnaniBaseUrl()
    ? process.env.AI_GNANI_MODEL_RT?.trim() || process.env.AI_GNANI_MODEL?.trim()
    : process.env.AI_MODEL_RT?.trim() || process.env.AI_MODEL?.trim();
  // Synchronous view only: the discovered pool needs a network call, so health
  // reports the configured chain and the panel size, not the live pool contents.
  const panel = explicit
    ? explicit.split(",").map((s) => s.trim()).filter(Boolean)
    : DEFAULT_MODEL_CHAIN.slice(0, panelSize());
  return {
    mode: keyPresent ? process.env.ANALYST_MODE?.trim() || "buddy" : "heuristic (no AI_API_KEY)",
    configured: keyPresent,
    provider: { baseUrl: providerBaseUrl(), keyPresent },
    panelSize: panel.length,
    panel,
    chains: {
      recon: chain("recon"),
      rt: chain("rt"),
      bt: chain("bt"),
      judge: chain("judge"),
      guide: chain("guide"),
    },
  };
}

export { DEFAULT_MODEL_CHAIN as defaultModelChain };
