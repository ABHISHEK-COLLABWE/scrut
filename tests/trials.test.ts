import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  FREE_SCANS,
  PAYWALL_ENABLED,
  monthlyLimitBody,
  nextUtcMonthStart,
  scanAllowanceInfo,
  startOfUtcMonth,
  upgradeRequiredBody,
} from "../apps/web/src/lib/trials.js";
import { PRO_SCANS_PER_MONTH } from "../apps/web/src/lib/pricing.js";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const scansFn = read("../convex/functions/scans.ts");
const dbAdapter = read("../packages/db/src/convex/index.ts");
const scanLib = read("../apps/web/src/lib/scans.ts");
const singleRoute = read("../apps/web/src/app/api/scans/route.ts");
const chunkedRoute = read("../apps/web/src/app/api/scans/chunked/route.ts");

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

describe("the monthly window", () => {
  it("starts at 00:00 UTC on the 1st and rolls to the next month", () => {
    const mid = new Date("2026-03-17T18:42:00Z");
    expect(startOfUtcMonth(mid).toISOString()).toBe("2026-03-01T00:00:00.000Z");
    expect(nextUtcMonthStart(mid).toISOString()).toBe("2026-04-01T00:00:00.000Z");
  });
});

describe("402 bodies", () => {
  it("unpaid accounts are pointed at Pro and the free demo", () => {
    const body = upgradeRequiredBody();
    expect(body.error).toBe("upgrade_required");
    expect(body.message).toMatch(/Pro feature/);
    expect(body.message).toMatch(/demo is free/);
    expect(body.upgradeUrl).toBe("/#pricing");
  });

  it("a spent Pro allowance names the reset instant", () => {
    const body = monthlyLimitBody();
    expect(body.error).toBe("monthly_limit_reached");
    expect(body.message).toContain(String(PRO_SCANS_PER_MONTH));
    expect(new Date(body.resetsAt).getTime()).toBeGreaterThan(Date.now());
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
    // Both routes answer the shared 402 bodies, and the chunked start gates
    // its "uploading" row directly.
    expect(singleRoute).toContain("upgradeRequiredBody()");
    expect(singleRoute).toContain("monthlyLimitBody()");
    expect(chunkedRoute).toContain("upgradeRequiredBody()");
    expect(chunkedRoute).toContain("monthlyLimitBody()");
    expect(chunkedRoute).toContain("data.scans.createGated(fresh");
  });
});
