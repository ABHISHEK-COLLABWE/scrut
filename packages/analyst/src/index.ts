import { OpenRouterAnalyst } from "./pipeline.js";
import { HeuristicAnalyst } from "./pipeline.js";
import { BuddyAgentAnalyst } from "./buddy-agent.js";
import type { Analyst } from "./interface.js";

export type { Analyst, AnalystContext, AnalystResult, AnalystEvent } from "./interface.js";
export { OpenRouterAnalyst, HeuristicAnalyst } from "./pipeline.js";
export { BuddyAgentAnalyst } from "./buddy-agent.js";
export { extractJson, OpenRouterError } from "./openrouter.js";

/**
 * Pick the analyst implementation from env:
 * - ANALYST_MODE=buddy (default when a key exists): HackingBuddyGPT-style agentic pentest
 * - ANALYST_MODE=pipeline: the original RT/BT/Judge single-pass pipeline
 * - no key: offline heuristics
 */
export function createAnalystFromEnv(): Analyst {
  const key = process.env.OPENROUTER_API_KEY?.trim();
  const model = process.env.OPENROUTER_MODEL?.trim() || "google/gemini-2.0-flash-001";
  const mode = process.env.ANALYST_MODE?.trim() || "buddy";
  if (!key) return new HeuristicAnalyst();
  if (mode === "pipeline") return new OpenRouterAnalyst(key, model);
  return new BuddyAgentAnalyst(key, model);
}
