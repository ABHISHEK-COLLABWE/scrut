import { describe, it, expect } from "vitest";
import { readFile } from "node:fs/promises";
import { reviveScanDates } from "../apps/web/src/lib/scan-dates.js";
import type { ScanRecord } from "../apps/web/src/lib/scans";

/**
 * Stage 0's remaining half: stop re-reading the dashboard's whole scan history
 * on every load. It fails silently when it regresses — a cache that is never
 * invalidated just shows yesterday. These pin the rules that make it do its
 * job. (The connection-pooling half retired with Postgres; Convex manages its
 * own connections.)
 */
async function src(rel: string) {
  return readFile(new URL(rel, import.meta.url), "utf8");
}

describe("dashboard scan cache", () => {
  it("is per-owner, tagged, and bounded in age", async () => {
    const lib = await src("../apps/web/src/lib/scans.ts");
    expect(lib).toContain("export function scanListTag");
    expect(lib).toMatch(/return `scan-list:\$\{ownerId\}`/);
    expect(lib).toContain("unstable_cache");
    expect(lib).toContain('tags: [scanListTag(ownerId)]');
    expect(lib).toMatch(/revalidate:\s*15/);
  });

  it("drops the tag from every write path the dashboard reads", async () => {
    const lib = await src("../apps/web/src/lib/scans.ts");
    const body = (name: string) =>
      lib.slice(lib.indexOf(`export async function ${name}`)).split("\n}\n")[0] ?? "";
    for (const fn of [
      "createScan",
      "deleteFinding",
      "deleteScan",
      "deleteAllFindings",
      "disputeFinding",
    ]) {
      expect(body(fn), `${fn} must invalidate the tag`).toContain("dropScanList(");
    }
    // The pipeline writes findings and the final status after the response.
    const route = await src("../apps/web/src/app/api/scans/route.ts");
    expect(route.match(/revalidateTag\(scanListTag\(ownerId\)\)/g) ?? []).toHaveLength(2);
  });

  it("serves the dashboard from the cached read", async () => {
    const page = await src("../apps/web/src/app/dashboard/page.tsx");
    expect(page).toContain("cachedListScans(ownerId)");
    expect(page).not.toMatch(/\blistScans\(ownerId\)/);
  });

  it("revives the Dates the cache serialises away", () => {
    const cached = JSON.parse(
      JSON.stringify([
        {
          id: "s1",
          ownerId: "u1",
          status: "done",
          sourceName: "app.zip",
          sourceKind: "zip",
          riskScore: 40,
          verdictSummary: null,
          error: null,
          createdAt: new Date("2026-10-01T10:00:00.000Z"),
          startedAt: new Date("2026-10-01T10:00:01.000Z"),
          finishedAt: null,
          stats: null,
          findings: [],
          events: [
            {
              id: "e1",
              scanId: "s1",
              ts: new Date("2026-10-01T10:00:02.000Z"),
              agent: "recon",
              level: "info",
              message: "start",
              meta: null,
            },
          ],
        },
      ])
    ) as ScanRecord[];

    // What the cache hands back is JSON: strings where Dates used to be.
    expect(typeof (cached[0]!.createdAt as unknown as string)).toBe("string");

    const [scan] = reviveScanDates(cached);
    expect(scan!.createdAt.getTime()).toBe(Date.parse("2026-10-01T10:00:00.000Z"));
    expect(scan!.startedAt!.getTime()).toBe(Date.parse("2026-10-01T10:00:01.000Z"));
    expect(scan!.finishedAt).toBeNull();
    expect(scan!.events[0]!.ts.getTime()).toBe(Date.parse("2026-10-01T10:00:02.000Z"));
  });
});
