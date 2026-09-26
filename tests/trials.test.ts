import { describe, expect, it } from "vitest";
import { trialsLeftInfo, PAYWALL_ENABLED } from "../apps/web/src/lib/trials.js";

describe("trialsLeftInfo", () => {
  it("counts down from the limit", () => {
    expect(trialsLeftInfo(0)).toEqual({
      left: 3,
      limit: 3,
      exhausted: false,
      paywallEnabled: false,
    });
    expect(trialsLeftInfo(2)).toEqual({
      left: 1,
      limit: 3,
      exhausted: false,
      paywallEnabled: false,
    });
  });

  it("is exhausted at the limit and never negative beyond it", () => {
    expect(trialsLeftInfo(3).exhausted).toBe(true);
    expect(trialsLeftInfo(7).left).toBe(0);
    expect(trialsLeftInfo(7).exhausted).toBe(true);
  });

  it("defaults the paywall to disabled so testing is never gated", () => {
    // The kill switch exists so the core flow stays open during testing; the
    // cap comes back with PAYWALL_ENABLED=true in the environment.
    expect(PAYWALL_ENABLED).toBe(false);
    expect(trialsLeftInfo(3).paywallEnabled).toBe(false);
  });
});
