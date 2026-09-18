import { describe, expect, it } from "vitest";
import {
  consolidateFindings,
  normalizeRaw,
  riskScore,
} from "../packages/core/src/normalize.js";
import type { RawFinding, Finding } from "../packages/core/src/schemas.js";

const raw = (over: Partial<RawFinding>): RawFinding => ({
  tool: "gitleaks",
  ruleId: "aws-key",
  severity: "critical",
  title: "Hardcoded secret",
  ...over,
});

const finding = (over: Partial<Finding>): Finding => ({
  severity: "high",
  title: "Some issue",
  source: "analyst",
  dedupeKey: "rt:test-1",
  ...over,
});

describe("normalizeRaw", () => {
  it("builds a stable dedupe key from tool, cwe, path and line bucket", () => {
    const a = normalizeRaw(raw({ path: "src/a.ts", startLine: 12 }));
    const b = normalizeRaw(raw({ path: "src/a.ts", startLine: 14 }));
    const c = normalizeRaw(raw({ path: "src/a.ts", startLine: 40 }));
    expect(a.dedupeKey).toBe(b.dedupeKey); // same 5-line bucket
    expect(a.dedupeKey).not.toBe(c.dedupeKey); // different bucket
  });

  it("normalizes windows paths and formats line ranges", () => {
    const f = normalizeRaw(raw({ path: "src\\lib\\a.ts", startLine: 3, endLine: 9 }));
    expect(f.path).toBe("src/lib/a.ts");
    expect(f.lines).toBe("3-9");
  });

  it("maps tools to sources", () => {
    expect(normalizeRaw(raw({ tool: "gitleaks" })).source).toBe("secrets");
    expect(normalizeRaw(raw({ tool: "npm-audit" })).source).toBe("deps");
    expect(normalizeRaw(raw({ tool: "semgrep" })).source).toBe("sast");
  });
});

describe("consolidateFindings", () => {
  it("merges analyst finding with deterministic evidence on same file+line", () => {
    const det = [
      normalizeRaw(raw({ tool: "gitleaks", path: "config.js", startLine: 10, cwe: "CWE-798", message: "aws-access-token detected" })),
    ];
    const analyst = [
      finding({
        title: "Hardcoded database password",
        cwe: "CWE-798",
        path: "config.js",
        lines: "12",
        confidence: 70,
        dedupeKey: "rt:hardcoded-db-password",
      }),
    ];
    const merged = consolidateFindings(det, analyst);
    expect(merged).toHaveLength(1);
    expect(merged[0]!.confidence).toBe(90); // corroborated bump
    expect(merged[0]!.reasoning).toContain("Deterministic tool evidence");
  });

  it("keeps deterministic findings the analyst did not mention", () => {
    const det = [normalizeRaw(raw({ tool: "semgrep", path: "x.ts", startLine: 1 }))];
    const merged = consolidateFindings(det, []);
    expect(merged).toHaveLength(1);
  });

  it("sorts by severity", () => {
    const merged = consolidateFindings(
      [],
      [
        finding({ severity: "low", dedupeKey: "a" }),
        finding({ severity: "critical", dedupeKey: "b" }),
        finding({ severity: "medium", dedupeKey: "c" }),
      ]
    );
    expect(merged.map((f) => f.severity)).toEqual(["critical", "medium", "low"]);
  });
});

describe("riskScore", () => {
  it("is 0 with no findings", () => {
    expect(riskScore([])).toBe(0);
  });

  it("weights critical findings heavily and caps at 100", () => {
    const five = Array.from({ length: 5 }, (_, i) =>
      finding({ severity: "critical", dedupeKey: `k${i}` })
    );
    expect(riskScore(five)).toBe(100);
    expect(riskScore([finding({ severity: "medium", dedupeKey: "m" })])).toBe(5);
  });
});
