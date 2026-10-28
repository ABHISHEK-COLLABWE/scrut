import { describe, expect, it } from "vitest";
import { trialsLeftInfo, PAYWALL_ENABLED } from "../apps/web/src/lib/trials.js";

describe("trialsLeftInfo", () => {
  it("counts down from the daily allowance", () => {
    expect(trialsLeftInfo(0)).toEqual({
      left: 1,
      limit: 1,
      exhausted: false,
      paywallEnabled: true,
    });
  });

  it("is exhausted at the limit and never negative beyond it", () => {
    expect(trialsLeftInfo(1).exhausted).toBe(true);
    expect(trialsLeftInfo(7).left).toBe(0);
    expect(trialsLeftInfo(7).exhausted).toBe(true);
  });

  it("defaults the paywall to on, now that Pro is sold", () => {
    // The kill switch still exists for local testing: PAYWALL_ENABLED=false in
    // the environment opens the flow. Unset must mean "gated".
    expect(PAYWALL_ENABLED).toBe(true);
    expect(trialsLeftInfo(0).paywallEnabled).toBe(true);
  });
});
