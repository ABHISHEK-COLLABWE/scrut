import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  FREE_SCANS,
  PAYWALL_ENABLED,
  TRIAL_MS,
  isTrialActive,
  monthlyLimitBody,
  nextUtcMonthStart,
  scanAllowanceInfo,
  startOfUtcDay,
  startOfUtcMonth,
  trialDailyLimitBody,
  trialEndsAt,
  upgradeRequiredBody,
} from "../apps/web/src/lib/trials.js";
import {
  PRO_SCANS_PER_MONTH,
  TRIAL_DAYS,
  TRIAL_SCANS_PER_DAY,
} from "../apps/web/src/lib/pricing.js";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const scansFn = read("../convex/functions/scans.ts");
const dbAdapter = read("../packages/db/src/convex/index.ts");
const scanLib = read("../apps/web/src/lib/scans.ts");
const singleRoute = read("../apps/web/src/app/api/scans/route.ts");
const chunkedRoute = read("../apps/web/src/app/api/scans/chunked/route.ts");
const authLib = read("../apps/web/src/lib/auth.ts");

describe("scanAllowanceInfo", () => {
  it("gives an unpaid account no scans at all", () => {
    expect(FREE_SCANS).toBe(0);
    expect(scanAllowanceInfo(0, false)).toMatchObject({
      left: 0,
      limit: 0,
      exhausted: true,
      isPro: false,
    });
  });

  it("counts down the Pro monthly allowance and never goes negative", () => {
    expect(scanAllowanceInfo(0, true)).toMatchObject({
      left: PRO_SCANS_PER_MONTH,
      limit: PRO_SCANS_PER_MONTH,
      exhausted: false,
      isPro: true,
    });
    expect(scanAllowanceInfo(PRO_SCANS_PER_MONTH, true).exhausted).toBe(true);
    expect(scanAllowanceInfo(PRO_SCANS_PER_MONTH + 7, true).left).toBe(0);
  });

  it("defaults the paywall to on, now that Pro is sold", () => {
    // The kill switch still exists for local testing: PAYWALL_ENABLED=false in
    // the environment opens the flow. Unset must mean "gated".
    expect(PAYWALL_ENABLED).toBe(true);
    expect(scanAllowanceInfo(0, false).paywallEnabled).toBe(true);
  });
});

describe("the 7-day free trial", () => {
  it("lasts 7 days from the first signed-in touch", () => {
    expect(TRIAL_DAYS).toBe(7);
    expect(TRIAL_MS).toBe(7 * 24 * 60 * 60 * 1000);
    const start = new Date("2026-03-01T10:00:00Z");
    expect(trialEndsAt(start)).toBe(start.getTime() + TRIAL_MS);
    expect(isTrialActive(start, start.getTime() + TRIAL_MS - 1)).toBe(true);
    expect(isTrialActive(start, start.getTime() + TRIAL_MS)).toBe(false);
    expect(isTrialActive(null)).toBe(false);
  });

  it("gives 2 scans per UTC day of any kind while active", () => {
    expect(TRIAL_SCANS_PER_DAY).toBe(2);
    const trial = { active: true, endsAt: Date.now() + 1000 };
    expect(scanAllowanceInfo(0, false, trial)).toMatchObject({
      left: 2,
      limit: 2,
      exhausted: false,
      trialActive: true,
    });
    expect(scanAllowanceInfo(2, false, trial)).toMatchObject({
      left: 0,
      exhausted: true,
      trialActive: true,
    });
    expect(scanAllowanceInfo(0, true, trial)).toMatchObject({ trialActive: false });
  });

  it("starts the daily window at 00:00 UTC", () => {
    expect(startOfUtcDay(new Date("2026-03-17T18:42:00Z")).toISOString()).toBe(
      "2026-03-17T00:00:00.000Z"
    );
  });
});

describe("the monthly window", () => {
  it("starts at 00:00 UTC on the 1st and rolls to the next month", () => {
    const mid = new Date("2026-03-17T18:42:00Z");
    expect(startOfUtcMonth(mid).toISOString()).toBe("2026-03-01T00:00:00.000Z");
    expect(nextUtcMonthStart(mid).toISOString()).toBe("2026-04-01T00:00:00.000Z");
  });
});

describe("402 bodies", () => {
  it("refuses every scan type once the trial ends, until Pro is purchased", () => {
    const body = upgradeRequiredBody();
    expect(body.error).toBe("upgrade_required");
    expect(body.message).toMatch(/purchase Pro/);
    expect(body.message).toMatch(/locked/);
    expect(body.message).toMatch(/demo is free/);
    expect(body.upgradeUrl).toBe("/#pricing");
  });

  it("a spent Pro allowance names the reset instant", () => {
    const body = monthlyLimitBody();
    expect(body.error).toBe("monthly_limit_reached");
    expect(body.message).toContain(String(PRO_SCANS_PER_MONTH));
    expect(new Date(body.resetsAt).getTime()).toBeGreaterThan(Date.now());
  });

  it("a spent trial day names the daily reset instant and covers every scan type", () => {
    const body = trialDailyLimitBody();
    expect(body.error).toBe("trial_daily_limit_reached");
    expect(body.message).toContain(String(TRIAL_SCANS_PER_DAY));
    expect(body.message).toMatch(/repo, file or live URL/);
    expect(new Date(body.resetsAt).getTime()).toBeGreaterThan(Date.now());
  });
});

describe("one allowance for repo, file and live URL scans", () => {
  it("single-file checks spend the same allowance as every other scan", () => {
    // No side door: a file check is gated like a repo upload and counted in
    // the window, so 2 free scans a day means 2 scans of any kind.
    expect(singleRoute).not.toContain("skipAllowance");
    expect(singleRoute).not.toContain("excludeKind");
    expect(chunkedRoute).not.toContain("excludeKind");
    expect(scansFn).not.toContain("excludeKind");
    expect(dbAdapter).not.toContain("excludeKind");
    expect(scanLib).not.toContain("excludeKind");
    expect(authLib).not.toContain("excludeKind");
    expect(authLib).toContain("countCompleted(clerkId, since)");
  });

  it("live URL scans are allowed during the trial and count through the same gate", () => {
    // The old Pro-only 403 is gone: getScanAccess decides trial vs Pro vs
    // locked, and the URL branch rides the same gate as every other scan.
    expect(singleRoute).not.toContain("pro_required");
    expect(singleRoute).toContain("sourceKind: \"url\",");
    expect(authLib).toContain("liveUrlScans: pro || trialActive");
    expect(authLib).toContain("return isProRow(row) || isTrialActive(row.trialStartedAt)");
  });
});

describe("monthly admission is atomic", () => {
  it("counts and inserts in one serializable mutation", () => {
    const gate = scansFn.slice(
      scansFn.indexOf("export const createGated"),
      scansFn.indexOf("export const get ")
    );
    const countAt = gate.indexOf('withIndex("by_owner_created"');
    const insertAt = gate.indexOf("insertScan(ctx, a)");
    expect(countAt).toBeGreaterThan(-1);
    // The insert happens only after the count, inside the same transaction —
    // parallel starts can no longer all pass a separate read.
    expect(insertAt).toBeGreaterThan(countAt);
    // The function resolves the window from either wire name, so a web deploy
    // and a Convex deploy can land in either order without breaking scans.
    expect(gate).toContain("a.windowLimit ?? a.dailyLimit");
    expect(gate).toContain("if (used >= limit)");
    // Only failed runs are free: everything else in the window counts,
    // including an upload that never finished.
    expect(gate).toContain('row.status !== "failed"');
  });

  it("both intake paths ride the gate, not a separate count", () => {
    // createScan hands the gate to the insert and reports the refusal.
    expect(scanLib).toContain("data.scans.createGated(");
    expect(scanLib).toContain('reason: gated.reason === "active" ? "active_limit" : "free_limit"');
    // The adapter converts the window to epoch ms for the mutation. It sends
    // the legacy wire name (see convex/functions/scans.ts) so a web deploy can
    // precede the Convex deploy.
    expect(dbAdapter).toContain("since: gate.since.getTime()");
    expect(dbAdapter).toContain("dailyLimit: gate.windowLimit");
    // Both routes read the shared entitlement (Pro monthly, trial daily,
    // expired refused), answer the shared 402 bodies, and the chunked start
    // gates its "uploading" row directly.
    expect(authLib).toContain("upgradeRequiredBody()");
    expect(authLib).toContain("trialDailyLimitBody()");
    expect(singleRoute).toContain("getScanAccess(ownerId");
    expect(singleRoute).toContain("monthlyLimitBody");
    expect(chunkedRoute).toContain("getScanAccess(ownerId");
    expect(chunkedRoute).toContain("monthlyLimitBody");
    expect(chunkedRoute).toContain("data.scans.createGated(fresh");
  });
});
