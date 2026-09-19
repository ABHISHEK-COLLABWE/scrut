/**
 * Merges what several independent models reported, and measures their agreement.
 *
 * This is the part that makes a panel of models worth its cost rather than
 * merely expensive. A single model has one set of blind spots: if it never thinks
 * of an id-in-the-URL attack, that attack is simply absent from the report and
 * nothing in the output admits it. Different model families fail differently, so
 * disagreement between them is information in both directions:
 *
 *   - several independent models report the same weakness -> real signal, and
 *     independent of any one model's priors
 *   - exactly one model reports it -> still worth reporting, but a claim resting
 *     on one model's say-so deserves lower confidence
 *
 * All of this is computed here in code from who-reported-what. The models are
 * never asked to count their own agreement: they would hallucinate the number,
 * and it is not something they can actually know.
 *
 * Pure functions, no network, no model calls — so the matching rules can be
 * tested exhaustively.
 */
import type { AttackPath, Finding, Severity } from "@vibesec/core";

export interface CorroboratedPath extends AttackPath {
  /** Ids of the models that independently reported this, best-first order preserved. */
  models: string[];
  /** How many models reported it. 1 means a single model's claim. */
  corroboration: number;
}

/** Words that carry no signal when comparing two security titles. */
const STOPWORDS = new Set([
  "a",
  "an",
  "the",
  "in",
  "on",
  "of",
  "to",
  "and",
  "or",
  "for",
  "with",
  "without",
  "via",
  "is",
  "are",
  "no",
  "not",
  "missing",
  "issue",
  "vulnerability",
  "vulnerabilities",
  "possible",
  "potential",
  "user",
]);

export function titleTokens(title: string): Set<string> {
  return new Set(
    title
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOPWORDS.has(w))
  );
}

/** Jaccard similarity of two titles: 0 = unrelated, 1 = identical wording. */
export function titleSimilarity(a: string, b: string): number {
  const ta = titleTokens(a);
  const tb = titleTokens(b);
  if (!ta.size || !tb.size) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / (ta.size + tb.size - shared);
}

/** Normalised repo-relative path, with any line/range suffix removed. */
function pathKey(path: string | null | undefined): string | null {
  if (!path) return null;
  const p = path
    .replace(/\\/g, "/")
    .replace(/^[.\/]+/, "")
    .replace(/:\d+(-\d+)?$/, "")
    .replace(/\s+/g, "")
    .toLowerCase();
  return p || null;
}

/**
 * Are these the same file?
 *
 * Models disagree about how much path to give: one says `orders.ts`, another
 * `routes/orders.ts`. Refusing to match those would split one genuine weakness
 * into two entries and understate how many models agreed — worse, it would do so
 * precisely for the finding that is best evidenced. So a suffix match counts.
 */
function sameFilePath(a: string | null | undefined, b: string | null | undefined): boolean {
  const pa = pathKey(a);
  const pb = pathKey(b);
  if (!pa || !pb) return false;
  if (pa === pb) return true;
  return pa.endsWith(`/${pb}`) || pb.endsWith(`/${pa}`);
}

function cweKey(cwe: string | null | undefined): string | null {
  if (!cwe) return null;
  const m = cwe.toUpperCase().match(/CWE-?\s?(\d+)/);
  return m ? `CWE-${m[1]}` : cwe.toUpperCase().trim() || null;
}

/**
 * Are these two reports the same weakness?
 *
 * Deliberately not a single key match. Two models describing one missing
 * ownership check will rarely agree on wording, and will disagree about whether
 * the line number is 12 or 12-14 — but they will agree that it is an IDOR on the
 * same file, or the same CWE in the same place. Requiring one is too strict;
 * requiring both is too lax.
 */
export function isSameIssue(
  a: { title: string; cwe?: string | null; path?: string | null },
  b: { title: string; cwe?: string | null; path?: string | null }
): boolean {
  const similarity = titleSimilarity(a.title, b.title);
  const sameFile = sameFilePath(a.path, b.path);
  const ca = cweKey(a.cwe);
  const cb = cweKey(b.cwe);
  const sameCwe = ca !== null && ca === cb;

  // Same file and same bug class is the strongest available signal, and it is
  // the one case where wording can differ wildly and still be one weakness:
  // "IDOR: any user can read any order" and "Missing ownership check on order
  // lookup" share a single word yet are plainly the same finding. Requiring
  // textual overlap here would miss exactly the agreement worth surfacing.
  if (sameFile && sameCwe) return true;
  if (sameCwe && similarity >= 0.4) return true;
  if (sameFile && similarity >= 0.45) return true;
  // No shared file or class to lean on: demand near-identical wording.
  return similarity >= 0.7;
}

const SEVERITY_RANK: Record<string, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};
const RANK_TO_SEVERITY: Severity[] = ["critical", "high", "medium", "low", "info"];

/**
 * Merge every panel member's attack paths into one list.
 *
 * When models disagree about severity, take the highest: a single model calling
 * something critical is a claim the blue team should get to refute, and silently
 * averaging it down would hide exactly the disagreement worth surfacing.
 */
export function mergeAttackPaths(
  reports: { model: string; paths: AttackPath[] }[]
): CorroboratedPath[] {
  const merged: CorroboratedPath[] = [];

  for (const { model, paths } of reports) {
    for (const path of paths ?? []) {
      const existing = merged.find((m) => isSameIssue(m, path));
      if (!existing) {
        merged.push({ ...path, models: [model], corroboration: 1 });
        continue;
      }
      if (!existing.models.includes(model)) existing.models.push(model);
      existing.corroboration = existing.models.length;
      // Keep the most severe reading, and the richest narrative.
      if ((SEVERITY_RANK[path.severity] ?? 4) < (SEVERITY_RANK[existing.severity] ?? 4)) {
        existing.severity = path.severity;
      }
      if ((path.reasoning?.length ?? 0) > (existing.reasoning?.length ?? 0)) {
        existing.reasoning = path.reasoning;
        existing.exploitSummary = path.exploitSummary ?? existing.exploitSummary;
      }
      if (!existing.path && path.path) {
        existing.path = path.path;
        existing.lines = path.lines ?? existing.lines;
      }
      if (!existing.cwe && path.cwe) existing.cwe = path.cwe;
    }
  }

  return merged.sort(
    (a, b) =>
      b.corroboration - a.corroboration ||
      (SEVERITY_RANK[a.severity] ?? 4) - (SEVERITY_RANK[b.severity] ?? 4)
  );
}

/**
 * Attach corroboration to the judge's final findings.
 *
 * Done here rather than in the prompt because the judge only sees merged text;
 * we are the ones who actually know which model said what.
 *
 * Confidence gets a bounded nudge: two independent models reaching the same
 * conclusion is evidence, ten would not be ten times the evidence, so the boost
 * caps at +20 to avoid a popularity contest deciding a severity.
 */
export function attachCorroboration(
  findings: Finding[],
  paths: CorroboratedPath[]
): Finding[] {
  return findings.map((f) => {
    const match = paths.find((p) => isSameIssue(p, f));
    if (!match) return f;
    const boost = Math.min(20, (match.corroboration - 1) * 10);
    return {
      ...f,
      models: match.models,
      corroboration: match.corroboration,
      confidence:
        f.confidence == null ? f.confidence : Math.min(100, Math.round(f.confidence + boost)),
    };
  });
}

/** Human-readable agreement line for the transcript, e.g. "2 of 3 models". */
export function corroborationNote(path: { models: string[] }, panelSize: number): string {
  const n = path.models.length;
  return n >= panelSize ? `all ${panelSize} models` : `${n} of ${panelSize} models`;
}

/**
 * Combine several models' severity calls into the panel's own reading, used when
 * a finding has no judge verdict to defer to.
 */
export function panelSeverity(severities: Severity[]): Severity {
  if (!severities.length) return "info";
  const ranked = severities.map((s) => SEVERITY_RANK[s] ?? 2).sort((a, b) => a - b);
  return RANK_TO_SEVERITY[ranked[0] ?? 2] ?? "medium";
}
