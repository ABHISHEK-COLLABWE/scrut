import { describe, expect, it } from "vitest";
import { compareFindings, remediationHeadline } from "../apps/web/src/lib/remediation.js";

/**
 * A re-scan is the only evidence the product can offer that a fix worked, and
 * the dashboard hangs a claim ("9 of 12 no longer appear") on this comparison.
 * These tests pin the three buckets and the wording, including the cases where
 * the honest answer is to say nothing at all.
 */

const f = (dedupeKey: string, over: Partial<{ severity: string; title: string; path: string | null }> = {}) => ({
  dedupeKey,
  severity: over.severity ?? "high",
  title: over.title ?? `finding ${dedupeKey}`,
  path: over.path ?? null,
});

describe("compareFindings", () => {
  it("splits two scans into fixed, still present and new", () => {
    const previous = [f("a"), f("b"), f("c")];
    const latest = [f("b"), f("c"), f("d")];
    const result = compareFindings(previous, latest);

    expect(result.fixed.map((x) => x.dedupeKey)).toEqual(["a"]);
    expect(result.recurring.map((x) => x.dedupeKey)).toEqual(["b", "c"]);
    expect(result.new.map((x) => x.dedupeKey)).toEqual(["d"]);
    expect(result.previousTotal).toBe(3);
    expect(result.latestTotal).toBe(3);
    expect(result.resolved).toBe(1);
    expect(result.resolvedPct).toBe(33);
  });

  it("orders each bucket the way the scan listed it", () => {
    const previous = [f("z"), f("y"), f("x")];
    const latest = [f("y"), f("w"), f("v")];
    const result = compareFindings(previous, latest);
    expect(result.fixed.map((x) => x.dedupeKey)).toEqual(["z", "x"]);
    expect(result.recurring.map((x) => x.dedupeKey)).toEqual(["y"]);
    expect(result.new.map((x) => x.dedupeKey)).toEqual(["w", "v"]);
  });

  it("treats the same rule in a different file as a different finding", () => {
    const previous = [f("sast:sql:a.ts:10", { path: "a.ts" })];
    const latest = [f("sast:sql:b.ts:10", { path: "b.ts" })];
    const result = compareFindings(previous, latest);
    expect(result.fixed).toHaveLength(1);
    expect(result.new).toHaveLength(1);
  });

  it("counts a key once even if a malformed scan repeats it", () => {
    const result = compareFindings([f("a"), f("a"), f("b")], [f("a")]);
    expect(result.previousTotal).toBe(2);
    expect(result.fixed.map((x) => x.dedupeKey)).toEqual(["b"]);
    expect(result.resolved).toBe(1);
    expect(result.resolvedPct).toBe(50);
  });

  it("has no percentage when there was nothing to fix", () => {
    const result = compareFindings([], [f("a"), f("b")]);
    expect(result.previousTotal).toBe(0);
    expect(result.resolvedPct).toBeNull();
    expect(result.new).toHaveLength(2);
  });

  it("reports a clean re-scan without inventing a change", () => {
    const result = compareFindings([f("a")], [f("a")]);
    expect(result.fixed).toHaveLength(0);
    expect(result.new).toHaveLength(0);
    expect(result.resolvedPct).toBe(0);
    // Everything still present: the headline says so rather than "0 fixed".
    expect(remediationHeadline(result)).toBe(
      "No fixes have landed yet — 1 of 1 finding still present."
    );
  });
});

describe("remediationHeadline", () => {
  it("leads with the share that no longer appears", () => {
    // a, b and d are gone; c recurs; e is new.
    const result = compareFindings([f("a"), f("b"), f("c"), f("d")], [f("c"), f("e")]);
    expect(remediationHeadline(result)).toBe(
      "3 of 4 findings no longer appear (75%) — 1 still present, 1 new."
    );
  });

  it("drops the tail when everything was fixed", () => {
    const result = compareFindings([f("a"), f("b")], []);
    expect(remediationHeadline(result)).toBe("2 of 2 findings no longer appear (100%).");
  });

  it("explains an empty previous scan instead of printing 0 of 0", () => {
    expect(remediationHeadline(compareFindings([], [f("a")]))).toBe(
      "The previous scan found nothing; this one found 1 new issue."
    );
    expect(remediationHeadline(compareFindings([], []))).toBeNull();
  });

  it("says nothing when both scans are clean", () => {
    expect(remediationHeadline(compareFindings([], []))).toBeNull();
  });
});
