import { describe, expect, it } from "vitest";
import { diversifyByFamily } from "../packages/analyst/src/models.js";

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
