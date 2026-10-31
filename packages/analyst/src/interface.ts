import type { Finding, RawFinding, RepoMap } from "@vibesec/core";

export interface AnalystEvent {
  agent: "SYSTEM" | "RT-01" | "BT-02" | "JUDGE";
  level: "info" | "warn" | "error" | "success";
  message: string;
  meta?: Record<string, unknown>;
  /**
   * True when this line is operational plumbing rather than attack work:
   * model retries, fallbacks, schema repairs, catalogue checks. Internal
   * events are logged server-side but never written to the user-facing scan
   * transcript — the user watches an attack run, not the plumbing that keeps
   * the models available.
   */
  internal?: boolean;
}

export interface AnalystContext {
  repoPath: string;
  repoMap: RepoMap;
  /**
   * Public URL to attack directly (remote-target scans). When set, the agent
   * probes this instead of booting the archive as a local live target.
   * Validated upstream: public internet hosts only — never a private address.
   */
  targetUrl?: string;
  deterministicFindings: RawFinding[];
  emit: (event: AnalystEvent) => void;
  signal?: AbortSignal;
  /**
   * The total wall-clock budget of the AI phase, in milliseconds — the number
   * behind `signal`, passed so the analyst can RESERVE a slice per phase.
   * Without it the first phase consumes the deadline unchecked and the
   * verifier dies to the abort having confirmed nothing ("hit its time
   * budget" while every proposed path went overseen; measured live: a 43s
   * enumeration inside a 45s budget released a 2s verification).
   */
  budgetMs?: number;
}

export interface AnalystResult {
  findings: Finding[];
  verdictSummary: string;
  analystName: string;
  /**
   * Every model that actually contributed, in the order they answered.
   *
   * Carried on the result because "3 of 5 models agreed" is only meaningful if
   * the report can also say which five — and because the UI needs a denominator
   * for the agreement count, which the count alone cannot supply. Empty for the
   * offline analyst, which runs no models at all.
   */
  panel?: string[];
}

/**
 * The pluggable "analyst" slot. v1 ships a gateway-backed adapter, a
 * HackingBuddyGPT-style agentic pentest loop, and an offline heuristic
 * fallback; the future fine-tuned model implements the same interface and
 * drops in without touching the pipeline.
 */
export interface Analyst {
  analyze(ctx: AnalystContext): Promise<AnalystResult>;
  /** Display name of the concrete implementation. */
  readonly analystName: string;
}
