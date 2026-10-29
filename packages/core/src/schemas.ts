import { z } from "zod";

// ---------------------------------------------------------------------------
// Severity & agents
// ---------------------------------------------------------------------------

export const SEVERITIES = ["critical", "high", "medium", "low", "info"] as const;
export const SeveritySchema = z.enum(SEVERITIES);
export type Severity = (typeof SEVERITIES)[number];

export const SEVERITY_ORDER: Record<Severity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

/**
 * "malware" marks findings from the malware lens — code that behaves like the
 * attacker rather than code that lets one in. It is a scanner source, not an
 * analyst verdict: the deterministic lens flags, nothing is executed to prove it.
 */
export const SOURCES = ["secrets", "sast", "deps", "analyst", "malware"] as const;
export const SourceSchema = z.enum(SOURCES);
export type Source = (typeof SOURCES)[number];

export const AGENTS = ["SYSTEM", "SCANNER", "RT-01", "BT-02", "JUDGE"] as const;
export const AgentSchema = z.enum(AGENTS);
export type Agent = (typeof AGENTS)[number];

export const SCAN_STATUSES = ["queued", "running", "done", "failed"] as const;
export const ScanStatusSchema = z.enum(SCAN_STATUSES);
export type ScanStatus = (typeof SCAN_STATUSES)[number];

// ---------------------------------------------------------------------------
// Raw scanner output (deterministic tools, before normalization)
// ---------------------------------------------------------------------------

export const RawFindingSchema = z.object({
  tool: z.string(), // "gitleaks" | "semgrep" | "npm-audit" | ...
  ruleId: z.string(),
  severity: SeveritySchema,
  title: z.string(),
  message: z.string().optional(),
  cwe: z.string().optional(), // e.g. "CWE-798"
  path: z.string().optional(), // repo-relative, forward slashes
  startLine: z.number().int().nonnegative().optional(),
  endLine: z.number().int().nonnegative().optional(),
  cve: z.string().optional(),
  packageName: z.string().optional(),
  installedVersion: z.string().optional(),
  patchedVersion: z.string().optional(),
  confidence: z.number().min(0).max(100).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});
export type RawFinding = z.infer<typeof RawFindingSchema>;

// ---------------------------------------------------------------------------
// Final finding (after normalization / dedupe / analyst enrichment)
// ---------------------------------------------------------------------------

export const FindingSchema = z.object({
  severity: SeveritySchema,
  title: z.string().min(1),
  cwe: z.string().nullish(),
  path: z.string().nullish(),
  lines: z.string().nullish(), // "12-34"
  source: SourceSchema,
  confidence: z.number().min(0).max(100).nullish(),
  reasoning: z.string().nullish(),
  exploitPath: z.string().nullish(),
  remediation: z.string().nullish(),
  dedupeKey: z.string().min(1),
  // Plain-English layer. The analyst fills these when it runs; otherwise
  // `enrichFinding()` derives them deterministically (see plain-english.ts).
  whatIsWrong: z.string().nullish(),
  whyItMatters: z.string().nullish(),
  howToFix: z.string().nullish(),
  attackType: z.string().nullish(),
  /**
   * Which models independently reported this, when the red team ran as a panel.
   * Agreement between different model families is evidence a single model cannot
   * give, so it is recorded rather than discarded into one merged paragraph.
   * Null when the analyst ran solo or offline.
   */
  models: z.array(z.string()).nullish(),
  /** How many models reported it; 1 means one model's word alone. */
  corroboration: z.number().int().nonnegative().nullish(),
});
export type Finding = z.infer<typeof FindingSchema>;

// ---------------------------------------------------------------------------
// AI analyst pipeline schemas (strict JSON contracts with the model)
// ---------------------------------------------------------------------------

export const RepoMapSchema = z.object({
  files: z.array(
    z.object({
      path: z.string(),
      bytes: z.number().int().nonnegative(),
      ext: z.string(),
      isConfig: z.boolean(),
    })
  ),
  languages: z.array(z.string()),
  frameworks: z.array(z.string()),
  fileCount: z.number().int().nonnegative(),
});
export type RepoMap = z.infer<typeof RepoMapSchema>;

export const AttackPathSchema = z.object({
  title: z.string(),
  cwe: z.string().nullish(),
  severity: SeveritySchema,
  path: z.string().nullish(),
  lines: z.string().nullish(),
  reasoning: z.string(), // attack narrative: entry point -> steps -> impact
  exploitSummary: z.string().nullish(),
  confidence: z.number().min(0).max(100),
  /** Filled by the panel merge, not by the model. See analyst/consensus.ts. */
  models: z.array(z.string()).nullish(),
  corroboration: z.number().int().nonnegative().nullish(),
});
export type AttackPath = z.infer<typeof AttackPathSchema>;

export const RedTeamOutputSchema = z.object({
  attackPaths: z.array(AttackPathSchema).max(15),
});
export type RedTeamOutput = z.infer<typeof RedTeamOutputSchema>;

export const BlueTeamAssessmentSchema = z.object({
  title: z.string(),
  severity: SeveritySchema, // BT may downgrade or upgrade RT's guess
  verdict: z.enum(["confirmed", "likely", "unlikely", "false-positive"]),
  reasoning: z.string(),
  remediation: z.string(),
  confidence: z.number().min(0).max(100),
});
export type BlueTeamAssessment = z.infer<typeof BlueTeamAssessmentSchema>;

export const JudgeVerdictSchema = z.object({
  verdict: z.enum(["confirmed", "likely", "false-positive"]),
  severity: SeveritySchema,
  summary: z.string(),
});
export type JudgeVerdict = z.infer<typeof JudgeVerdictSchema>;

export const JudgeReportSchema = z.object({
  verdictSummary: z.string(), // 2-4 sentence plain-language verdict for the user
  findings: z.array(FindingSchema),
});

/**
 * What the malware lens returns to the pipeline. Deliberately shaped like a
 * ScannerRunResult so the caller merges it without special-casing.
 */
export const MalwareLensResultSchema = z.object({
  raw: z.array(RawFindingSchema),
  warnings: z.array(z.string()),
});
export type JudgeReport = z.infer<typeof JudgeReportSchema>;

// ---------------------------------------------------------------------------
// Scan events (live feed)
// ---------------------------------------------------------------------------

export type ScanEventPayload = {
  ts: string;
  agent: Agent;
  level: "info" | "warn" | "error" | "success";
  message: string;
  meta?: Record<string, unknown>;
};

export type ScanProgress = {
  status: ScanStatus;
  riskScore?: number;
  verdictSummary?: string;
  error?: string;
};
