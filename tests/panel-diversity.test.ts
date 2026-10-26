import { describe, expect, it } from "vitest";
import { diversifyByFamily, familyOf, panelDiversity } from "../packages/analyst/src/models.js";

/**
 * The panel used to be the top-N models by measured coding score. That is the
 * N most popular free models on the platform, which rate-limit together: all
 * three members 429 in the same second and the panel contributes nothing. The
 * fix is one model per provider family, which also sharpens corroboration
 * (independent weights agreeing is evidence).
 */
describe("diversifyByFamily", () => {
  const pool = [
    "nvidia/a",
    "nvidia/b",
    "zai/c",
    "qwen/d",
    "nvidia/e",
    "moonshot/f",
  ];

  it("takes the best model per family, one each", () => {
    expect(diversifyByFamily(pool, 3)).toEqual(["nvidia/a", "zai/c", "qwen/d"]);
  });

  it("tops up from the remainder when families run out", () => {
    // 2 families requested, 3 available: every distinct family appears.
    expect(diversifyByFamily(pool, 4)).toEqual(["nvidia/a", "zai/c", "qwen/d", "moonshot/f"]);
    // More seats than families: remainder models fill in, best-ranked first.
    expect(diversifyByFamily(pool, 6)).toEqual([
      "nvidia/a",
      "zai/c",
      "qwen/d",
      "moonshot/f",
      "nvidia/b",
      "nvidia/e",
    ]);
  });

  it("handles a single-family pool and degenerate sizes", () => {
    expect(diversifyByFamily(["x/1", "x/2"], 2)).toEqual(["x/1", "x/2"]);
    expect(diversifyByFamily(pool, 0)).toEqual([]);
    expect(diversifyByFamily([], 3)).toEqual([]);
  });
});

/**
 * The top-up rule above means a full panel can still be family-redundant, so
 * the panel's diversity has to be measured rather than assumed — otherwise the
 * report would call two checkpoints of one base model independent corroboration.
 */
describe("panelDiversity", () => {
  it("counts distinct families once, in seating order", () => {
    const read = panelDiversity(["nvidia/a", "zai/c", "qwen/d"]);
    expect(read.families).toEqual(["nvidia", "zai", "qwen"]);
    expect(read.repeats).toEqual([]);
  });

  it("flags every seat after the first in a family", () => {
    const read = panelDiversity(["nvidia/a", "zai/c", "nvidia/b"]);
    expect(read.families).toEqual(["nvidia", "zai"]);
    expect(read.repeats).toEqual(["nvidia/b"]);
  });

  it("measures a real topped-up panel", () => {
    const panel = diversifyByFamily(["x/1", "x/2", "y/3"], 3);
    expect(panel).toEqual(["x/1", "y/3", "x/2"]);
    expect(panelDiversity(panel).repeats).toEqual(["x/2"]);
  });

  it("treats an id with no prefix as its own family", () => {
    expect(familyOf("bare-model")).toBe("bare-model");
    expect(panelDiversity([]).families).toEqual([]);
  });
});
