import type { Finding, RawFinding } from "./schemas.js";
import { SEVERITY_ORDER, type Severity } from "./schemas.js";

/**
 * Normalize a raw deterministic-tool finding into the canonical Finding shape.
 * The dedupe key is deterministic: source + cwe/rule + path + line bucket.
 * Line buckets (5-line granularity) keep near-duplicate rows from piling up
 * while keeping semantically distinct findings separate.
 */
export function normalizeRaw(raw: RawFinding): Finding {
  const path = raw.path?.replace(/\\/g, "/").replace(/^\.\//, "") ?? null;
  const lines =
    raw.startLine != null
      ? `${raw.startLine}${raw.endLine != null && raw.endLine !== raw.startLine ? `-${raw.endLine}` : ""}`
      : null;

  const severity = raw.severity;

  const keyParts = [
    raw.tool,
    raw.cwe ?? raw.ruleId,
    path ?? "-",
    lines ? lineBucket(lines) : "-",
  ];

  return {
    severity,
    title: raw.title,
    cwe: raw.cwe ?? null,
    path,
    lines,
    source: sourceForTool(raw.tool),
    confidence: raw.confidence ?? null,
    reasoning: raw.message ?? null,
    exploitPath: null,
    remediation: raw.patchedVersion
      ? `Upgrade ${raw.packageName ?? "dependency"} to ${raw.patchedVersion}.`
      : null,
    dedupeKey: keyParts.join("|"),
  };
}

function lineBucket(lines: string): string {
  const m = /^(\d+)/.exec(lines);
  if (!m) return "-";
  const start = Number(m[1]);
  return `${Math.floor(start / 5) * 5}`;
}

function sourceForTool(tool: string): Finding["source"] {
  if (tool.includes("malware")) return "malware";
  if (tool.includes("gitleaks")) return "secrets";
  if (tool.includes("audit") || tool.includes("deps")) return "deps";
  if (tool.includes("semgrep") || tool.includes("sast")) return "sast";
  return "sast";
}

/**
 * Merge analyst (Red/Blue/Judge) findings with deterministic ones.
 * Two findings are considered the same issue when their paths overlap and
 * their CWEs match (or one of them has no CWE and titles are similar).
 * Deterministic evidence boosts analyst confidence.
 */
export function consolidateFindings(
  deterministic: Finding[],
  analyst: Finding[]
): Finding[] {
  const merged: Finding[] = [];
  const usedDeterministic = new Set<number>();

  for (const a of analyst) {
    const matchIdx = deterministic.findIndex(
      (d, i) =>
        !usedDeterministic.has(i) &&
        sameLocation(d, a) &&
        sameClass(d, a)
    );
    if (matchIdx >= 0) {
      usedDeterministic.add(matchIdx);
      const d = deterministic[matchIdx]!;
      merged.push({
        ...a,
        confidence: Math.min(100, (a.confidence ?? 60) + 20), // corroborated
        reasoning: d.reasoning
          ? `${a.reasoning ?? ""}\n\nDeterministic tool evidence: ${d.reasoning}`.trim()
          : a.reasoning,
        dedupeKey: a.dedupeKey || d.dedupeKey,
      });
    } else {
      merged.push(a);
    }
  }

  // Deterministic findings the analyst never spoke about stay as-is.
  deterministic.forEach((d, i) => {
    if (!usedDeterministic.has(i)) merged.push(d);
  });

  return merged.sort(
    (x, y) =>
      SEVERITY_ORDER[x.severity] - SEVERITY_ORDER[y.severity] ||
      (y.confidence ?? 0) - (x.confidence ?? 0)
  );
}

function sameLocation(a: Finding, b: Finding): boolean {
  if (!a.path || !b.path) return false;
  if (a.path !== b.path) return false;
  const la = parseStart(a.lines);
  const lb = parseStart(b.lines);
  if (la == null || lb == null) return true; // same file, unknown lines
  return Math.abs(la - lb) <= 10;
}

function sameClass(a: Finding, b: Finding): boolean {
  if (a.cwe && b.cwe) return a.cwe === b.cwe;
  return titleWords(a.title).some((w) => titleWords(b.title).includes(w));
}

function parseStart(lines: string | null | undefined): number | null {
  if (!lines) return null;
  const m = /^(\d+)/.exec(lines);
  return m ? Number(m[1]) : null;
}

function titleWords(title: string): string[] {
  return title
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 3);
}

/**
 * Risk score 0-100: weighted count of findings by severity, capped.
 * This is intentionally simple and explainable, not a black box.
 */
export function riskScore(findings: Finding[]): number {
  const weights: Record<Severity, number> = {
    critical: 25,
    high: 12,
    medium: 5,
    low: 2,
    info: 0,
  };
  const total = findings.reduce((acc, f) => acc + weights[f.severity], 0);
  return Math.min(100, Math.round(total));
}
