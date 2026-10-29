import { describe, it, expect } from "vitest";
import { readFile } from "node:fs/promises";
import {
  isPooledUrl,
  normalizePoolerUrl,
  resolveRuntimeUrl,
} from "../packages/db/src/connection.js";
import { reviveScanDates } from "../apps/web/src/lib/scan-dates.js";
import type { ScanRecord } from "../apps/web/src/lib/scans";

/**
 * Stage 0 is two moves — ride a connection pooler instead of the direct port,
 * and stop re-reading the dashboard's whole scan history on every load. Both
 * fail silently when they regress: pooling falls back to direct connections
 * without an error, and a cache that is never invalidated just shows yesterday.
 * These pin the rules that make each one actually do its job.
 */
async function src(rel: string) {
  return readFile(new URL(rel, import.meta.url), "utf8");
}

describe("prisma connection pooling", () => {
  it("recognises every shape of pooled URL", () => {
    expect(isPooledUrl("postgresql://postgres:pw@db.abc.supabase.co:5432/postgres")).toBe(false);
    expect(
      isPooledUrl("postgresql://postgres:pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres")
    ).toBe(true);
    expect(
      isPooledUrl("postgresql://postgres:pw@aws-0-ap-south-1.pooler.supabase.com:5432/postgres")
    ).toBe(true);
    expect(isPooledUrl("postgresql://u:p@ep-cool-pooler.us-east-2.aws.neon.tech/db")).toBe(true);
    expect(isPooledUrl("not a url")).toBe(false);
  });

  it("adds the two flags Prisma needs behind a pooler", () => {
    const url = new URL(
      normalizePoolerUrl(
        "postgresql://postgres:pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?sslmode=require"
      )
    );
    expect(url.searchParams.get("pgbouncer")).toBe("true");
    expect(url.searchParams.get("connection_limit")).toBe("1");
    expect(url.searchParams.get("sslmode")).toBe("require");
  });

  it("leaves a direct connection exactly as configured", () => {
    const direct = "postgresql://vibesec:vibesec@localhost:5432/vibesec";
    expect(normalizePoolerUrl(direct)).toBe(direct);
  });

  it("never overrides an explicit connection_limit", () => {
    const url = new URL(
      normalizePoolerUrl(
        "postgresql://postgres:pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres?connection_limit=5"
      )
    );
    expect(url.searchParams.get("connection_limit")).toBe("5");
  });

  it("prefers a pooled DATABASE_URL, ignores a direct one, falls back to DIRECT_URL", () => {
    const pooled =
      "postgresql://postgres:pw@aws-0-ap-south-1.pooler.supabase.com:6543/postgres";
    const direct = "postgresql://postgres:pw@db.abc.supabase.co:5432/postgres";

    expect(resolveRuntimeUrl({ DATABASE_URL: pooled, DIRECT_URL: direct })).toContain("6543");
    // A direct DATABASE_URL must not silently switch the app to another server.
    expect(resolveRuntimeUrl({ DATABASE_URL: direct, DIRECT_URL: direct })).toBe(direct);
    expect(resolveRuntimeUrl({ DIRECT_URL: direct })).toBe(direct);
  });

  it("hands the pooled URL to the client as a datasource override", async () => {
    const db = await src("../packages/db/src/index.ts");
    expect(db).toContain("datasourceUrl: runtimeUrl");
    // The schema's url stays the direct one: migrations need a real session.
    const schema = await readFile(
      new URL("../packages/db/prisma/schema.prisma", import.meta.url),
      "utf8"
    );
    expect(schema).toMatch(/url\s*=\s*env\("DIRECT_URL"\)/);
  });
});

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
