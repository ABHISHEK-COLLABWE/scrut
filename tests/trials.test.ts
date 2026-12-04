import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  freeLimitBody,
  trialsLeftInfo,
  PAYWALL_ENABLED,
} from "../apps/web/src/lib/trials.js";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const scansFn = read("../convex/functions/scans.ts");
const dbAdapter = read("../packages/db/src/convex/index.ts");
const scanLib = read("../apps/web/src/lib/scans.ts");
const singleRoute = read("../apps/web/src/app/api/scans/route.ts");
const chunkedRoute = read("../apps/web/src/app/api/scans/chunked/route.ts");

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

describe("freeLimitBody", () => {
  it("names the allowance and when it refills", () => {
    const body = freeLimitBody();
    expect(body.error).toBe("free_limit_reached");
    expect(body.message).toMatch(/scan a day/);
    expect(new Date(body.resetsAt).getTime()).toBeGreaterThan(Date.now());
  });
});

describe("daily admission is atomic", () => {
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
    expect(gate).toContain("if (used >= a.dailyLimit)");
    // Only failed runs are free: everything else started today counts,
    // including an upload that never finished.
    expect(gate).toContain('row.status !== "failed"');
  });

  it("both intake paths ride the gate, not a separate count", () => {
    // createScan hands the gate to the insert and reports the refusal.
    expect(scanLib).toContain("data.scans.createGated(");
    expect(scanLib).toContain('reason: gated.reason === "active" ? "active_limit" : "free_limit"');
    // The adapter converts the window to epoch ms for the mutation.
    expect(dbAdapter).toContain("since: gate.since.getTime()");
    expect(dbAdapter).toContain("dailyLimit: gate.dailyLimit");
    // Both routes answer the shared 402 body, and the chunked start gates its
    // "uploading" row directly.
    expect(singleRoute).toContain("freeLimitBody()");
    expect(chunkedRoute).toContain("freeLimitBody()");
    expect(chunkedRoute).toContain("data.scans.createGated(fresh");
  });
});
