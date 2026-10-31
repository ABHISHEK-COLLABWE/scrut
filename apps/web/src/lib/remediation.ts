/**
 * What changed between two scans of the same project.
 *
 * The dashboard already says how many findings exist. That number cannot answer
 * the question that actually decides whether this product is worth paying for:
 * *did the fixes work?* A second scan is the only evidence a user can get, and
 * until now the app threw it away — it rendered the union of every finding and
 * left the reader to diff two reports by eye.
 *
 * `dedupeKey` is what makes the comparison possible: it is stable across scans
 * (same rule, same file, same line), unique within a scan, and already stored on
 * every finding. No schema change, no extra query — one pass over two arrays.
 *
 * Deliberately structural types: this module is pure and unit-tested on its own,
 * so it must not pull in the data layer through `@/lib/scans`.
 */

export interface ComparableFinding {
  dedupeKey: string;
  severity: string;
  title: string;
  path: string | null;
}

export interface RemediationSummary {
  /** In the latest scan but not the previous one. */
  new: ComparableFinding[];
  /** In both — same rule, same place, still exploitable. */
  recurring: ComparableFinding[];
  /** In the previous scan but not the latest: no longer detected. */
  fixed: ComparableFinding[];
  latestTotal: number;
  previousTotal: number;
  /** `fixed.length`, named for the sentence the UI prints. */
  resolved: number;
  /**
   * Share of the previous scan's findings that no longer appear, 0-100.
   * Null when the previous scan had no findings — "0% fixed" would be a lie
   * when there was nothing to fix.
   */
  resolvedPct: number | null;
}

/** First occurrence wins; a scan cannot legitimately hold two rows for one key. */
function indexByKey(findings: ComparableFinding[]): Map<string, ComparableFinding> {
  const map = new Map<string, ComparableFinding>();
  for (const f of findings) {
    if (!f.dedupeKey || map.has(f.dedupeKey)) continue;
    map.set(f.dedupeKey, f);
  }
  return map;
}

/**
 * Compares the previous scan's findings with the latest one.
 *
 * Order matters and is the caller's job: `previous` is the older scan, `latest`
 * the newer one. Passing them the wrong way round reports every fix as a
 * regression, so the dashboard derives both from the same newest-first list.
 */
export function compareFindings(
  previous: ComparableFinding[],
  latest: ComparableFinding[]
): RemediationSummary {
  const before = indexByKey(previous);
  const after = indexByKey(latest);

  const added: ComparableFinding[] = [];
  const recurring: ComparableFinding[] = [];
  for (const [key, finding] of after) {
    if (before.has(key)) recurring.push(finding);
    else added.push(finding);
  }

  // Same de-duplication as `before`, so `fixed.length` can never exceed
  // `previousTotal` on a malformed scan.
  const counted = new Set<string>();
  const fixed = previous.filter((f) => {
    if (!f.dedupeKey || counted.has(f.dedupeKey)) return false;
    counted.add(f.dedupeKey);
    return !after.has(f.dedupeKey);
  });

  const previousTotal = before.size;
  return {
    // Preserve the order the caller passed in: newest-first scan order means
    // the list reads like the report it came from, not like a hash map.
    new: added,
    recurring,
    fixed,
    latestTotal: after.size,
    previousTotal,
    resolved: fixed.length,
    resolvedPct: previousTotal === 0 ? null : Math.round((fixed.length / previousTotal) * 100),
  };
}

/**
 * One sentence for the card's headline.
 *
 * Returns null when there is nothing honest to say — the caller hides the card
 * rather than printing "0 of 0 fixed".
 */
export function remediationHeadline(summary: RemediationSummary): string | null {
  const { resolvedPct, previousTotal, resolved, new: added, recurring } = summary;

  if (previousTotal === 0) {
    if (added.length === 0) return null;
    return `The previous scan found nothing; this one found ${added.length} new ${
      added.length === 1 ? "issue" : "issues"
    }.`;
  }

  // Both scans clean: there is no change to describe.
  if (resolved === 0 && recurring.length === 0 && added.length === 0) return null;

  const plural = previousTotal === 1 ? "" : "s";
  const tail: string[] = [];
  if (recurring.length) tail.push(`${recurring.length} still present`);
  if (added.length) tail.push(`${added.length} new`);

  if (resolved === 0) {
    // "No fix yet" is the honest reading of a re-scan that found everything
    // again, and it is the sentence that makes the product useful.
    return `No fixes have landed yet — ${recurring.length} of ${previousTotal} finding${plural} still present${
      added.length ? `, ${added.length} new` : ""
    }.`;
  }

  // "9 of 12 findings no longer appear (75%) — 2 still present, 1 new".
  return `${resolved} of ${previousTotal} finding${plural} no longer appear${
    resolvedPct === null ? "" : ` (${resolvedPct}%)`
  }${tail.length ? ` — ${tail.join(", ")}` : ""}.`;
}
