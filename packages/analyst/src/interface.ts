import type { Finding, RawFinding, RepoMap } from "@vibesec/core";

export interface AnalystEvent {
  agent: "SYSTEM" | "RT-01" | "BT-02" | "JUDGE";
  level: "info" | "warn" | "error" | "success";
  message: string;
  meta?: Record<string, unknown>;
}

export interface AnalystContext {
  repoPath: string;
  repoMap: RepoMap;
  deterministicFindings: RawFinding[];
  emit: (event: AnalystEvent) => void;
  signal?: AbortSignal;
}

export interface AnalystResult {
  findings: Finding[];
  verdictSummary: string;
  analystName: string;
}

/**
 * The pluggable "analyst" slot. v1 ships an OpenRouter adapter, a
 * HackingBuddyGPT-style agentic pentest loop, and an offline heuristic
 * fallback; the future fine-tuned model implements the same interface and
 * drops in without touching the pipeline.
 */
export interface Analyst {
  analyze(ctx: AnalystContext): Promise<AnalystResult>;
  /** Display name of the concrete implementation. */
  readonly analystName: string;
}
