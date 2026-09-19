import { describe, expect, it } from "vitest";
import {
  attachCorroboration,
  isSameIssue,
  mergeAttackPaths,
  panelSeverity,
  titleSimilarity,
} from "../packages/analyst/src/consensus.js";
import type { AttackPath, Finding } from "../packages/core/src/schemas.js";

/**
 * The consensus layer is where "run many models" becomes an actual analytic
 * claim rather than a bigger bill. These are pure functions over known inputs,
 * so the behaviour is pinned exactly.
 */

const path = (over: Partial<AttackPath> & { title: string }): AttackPath => ({
  cwe: null,
  severity: "high",
  path: null,
  lines: null,
  reasoning: "because",
  exploitSummary: null,
  confidence: 70,
  ...over,
});

const finding = (over: Partial<Finding> & { title: string }): Finding => ({
  severity: "high",
  cwe: null,
  path: null,
  lines: null,
  source: "analyst",
  confidence: 60,
  reasoning: null,
  exploitPath: null,
  remediation: null,
  dedupeKey: `k:${over.title}`,
  ...over,
});

describe("titleSimilarity", () => {
  it("does not require identical wording", () => {
    const s = titleSimilarity(
      "Missing ownership check on the orders endpoint",
      "Orders endpoint lacks an ownership check"
    );
    expect(s).toBeGreaterThan(0.5);
  });

  it("separates different weaknesses", () => {
    const s = titleSimilarity(
      "Missing ownership check on orders",
      "Hardcoded AWS access key in config"
    );
    expect(s).toBeLessThan(0.2);
  });
});

describe("isSameIssue", () => {
  it("matches two models describing the same bug in one file", () => {
    expect(
      isSameIssue(
        { title: "IDOR: any user can read any order", path: "routes/orders.ts", cwe: "CWE-639" },
        { title: "Missing ownership check on order lookup", path: "routes/orders.ts", cwe: "CWE-639" }
      )
    ).toBe(true);
  });

  it("matches on CWE plus similar wording even when paths disagree", () => {
    expect(
      isSameIssue(
        { title: "SQL injection in the search handler", path: "api/search.ts", cwe: "CWE-89" },
        { title: "Search endpoint vulnerable to SQL injection", path: "lib/db.ts", cwe: "CWE-89" }
      )
    ).toBe(true);
  });

  it("keeps unrelated issues apart even in the same directory", () => {
    expect(
      isSameIssue(
        { title: "Missing ownership check on orders", path: "routes/orders.ts", cwe: "CWE-639" },
        { title: "Hardcoded Stripe key committed", path: "routes/config.ts", cwe: "CWE-798" }
      )
    ).toBe(false);
  });

  it("does not match merely because both lack a path and a CWE", () => {
    expect(
      isSameIssue({ title: "Weak session cookie flags" }, { title: "Open redirect in login" })
    ).toBe(false);
  });
});

describe("mergeAttackPaths", () => {
  const idorA = path({
    title: "IDOR: any user can read any order",
    path: "routes/orders.ts",
    cwe: "CWE-639",
    severity: "medium",
    reasoning: "short",
  });
  const idorB = path({
    title: "Missing ownership check on order lookup",
    path: "routes/orders.ts",
    cwe: "CWE-639",
    severity: "critical",
    reasoning: "a considerably longer narrative that explains the full attack",
  });

  it("counts a weakness two models found independently", () => {
    const merged = mergeAttackPaths([
      { model: "model-a", paths: [idorA] },
      { model: "model-b", paths: [idorB] },
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]!.corroboration).toBe(2);
    expect(merged[0]!.models).toEqual(["model-a", "model-b"]);
  });

  it("keeps the most severe reading when models disagree", () => {
    const merged = mergeAttackPaths([
      { model: "model-a", paths: [idorA] },
      { model: "model-b", paths: [idorB] },
    ]);
    expect(merged[0]!.severity).toBe("critical");
  });

  it("keeps the richer narrative rather than the first one", () => {
    const merged = mergeAttackPaths([
      { model: "model-a", paths: [idorA] },
      { model: "model-b", paths: [idorB] },
    ]);
    expect(merged[0]!.reasoning).toContain("longer narrative");
  });

  it("marks a single-model claim as corroboration 1", () => {
    const merged = mergeAttackPaths([{ model: "model-a", paths: [idorA] }]);
    expect(merged[0]!.corroboration).toBe(1);
    expect(merged[0]!.models).toEqual(["model-a"]);
  });

  it("never counts the same model twice", () => {
    const merged = mergeAttackPaths([
      { model: "model-a", paths: [idorA, idorB] },
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]!.corroboration).toBe(1);
  });

  it("sorts agreement first, then severity", () => {
    const solo = path({ title: "Open redirect in the login callback", severity: "critical" });
    const merged = mergeAttackPaths([
      { model: "model-a", paths: [solo, idorA] },
      { model: "model-b", paths: [idorB] },
    ]);
    expect(merged[0]!.title).toContain("IDOR");
  });

  it("survives a model that returned nothing", () => {
    const merged = mergeAttackPaths([
      { model: "model-a", paths: [] },
      { model: "model-b", paths: [idorA] },
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]!.models).toEqual(["model-b"]);
  });
});

describe("attachCorroboration", () => {
  const merged = mergeAttackPaths([
    { model: "model-a", paths: [path({ title: "IDOR: read any order", path: "routes/orders.ts", cwe: "CWE-639" })] },
    { model: "model-b", paths: [path({ title: "Missing ownership check on orders", path: "routes/orders.ts", cwe: "CWE-639" })] },
    { model: "model-c", paths: [path({ title: "Missing ownership check on orders", path: "routes/orders.ts", cwe: "CWE-639" })] },
  ]);

  it("attaches the reporting models to the judge's finding", () => {
    const out = attachCorroboration(
      [finding({ title: "Orders endpoint has no ownership check", path: "routes/orders.ts", cwe: "CWE-639" })],
      merged
    );
    expect(out[0]!.corroboration).toBe(3);
    expect(out[0]!.models).toEqual(["model-a", "model-b", "model-c"]);
  });

  it("raises confidence for agreement, with a cap", () => {
    const out = attachCorroboration(
      [finding({ title: "Orders endpoint has no ownership check", path: "routes/orders.ts", cwe: "CWE-639", confidence: 50 })],
      merged
    );
    // 3 models -> +20, which is also the ceiling: ten models is not ten times the evidence.
    expect(out[0]!.confidence).toBe(70);
  });

  it("leaves a finding no model reported untouched", () => {
    const soloFinding = finding({ title: "Verbose stack traces returned to clients", confidence: 40 });
    const out = attachCorroboration([soloFinding], merged);
    expect(out[0]!.corroboration).toBeUndefined();
    expect(out[0]!.models).toBeUndefined();
    expect(out[0]!.confidence).toBe(40);
  });

  it("matches regardless of how much path each report gives", () => {
    // One model says orders.ts, another routes/orders.ts: still one weakness.
    const split = mergeAttackPaths([
      { model: "a", paths: [path({ title: "IDOR on order lookup", path: "orders.ts", cwe: "CWE-639" })] },
      { model: "b", paths: [path({ title: "Order endpoint leaks other users' data", path: "routes/orders.ts", cwe: "CWE-639" })] },
    ]);
    expect(split).toHaveLength(1);
    expect(split[0]!.corroboration).toBe(2);
  });

  it("keeps two distinct bugs in different files apart", () => {
    // Both CWE-89, both in the same directory — still two separate weaknesses,
    // and merging them would understate the report.
    const split = mergeAttackPaths([
      { model: "a", paths: [path({ title: "SQL injection in the search filter", path: "api/search.ts", cwe: "CWE-89" })] },
      { model: "b", paths: [path({ title: "Hardcoded database password in the connection setup", path: "api/db.ts", cwe: "CWE-798" })] },
    ]);
    expect(split).toHaveLength(2);
  });

  it("does not crash when the model reported no confidence", () => {
    const out = attachCorroboration(
      [finding({ title: "Missing ownership check on orders", path: "routes/orders.ts", confidence: undefined as unknown as number })],
      merged
    );
    expect(out).toHaveLength(1);
  });
});

describe("panelSeverity", () => {
  it("takes the most severe call in the panel", () => {
    expect(panelSeverity(["low", "critical", "medium"])).toBe("critical");
  });

  it("defaults to info when nobody called a severity", () => {
    expect(panelSeverity([])).toBe("info");
  });
});
