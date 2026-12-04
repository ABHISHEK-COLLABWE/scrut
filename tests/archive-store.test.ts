import { describe, it, expect, vi, afterEach } from "vitest";
import { readFile } from "node:fs/promises";

/**
 * The archive moved off the scan row, and the failure mode of getting it wrong
 * is silent: a scan that uploads to a bucket the pipeline never reads reports
 * "no uploaded archive", and a cleanup path that forgets the object leaks the
 * customer's source into storage forever. These pin both halves.
 */

async function src(rel: string) {
  return readFile(new URL(rel, import.meta.url), "utf8");
}

const ENV_KEYS = [
  "ARCHIVE_S3_BUCKET",
  "ARCHIVE_S3_REGION",
  "ARCHIVE_S3_ACCESS_KEY_ID",
  "ARCHIVE_S3_SECRET_ACCESS_KEY",
  "ARCHIVE_S3_ENDPOINT",
];

async function loadStore(env: Record<string, string> = {}) {
  vi.resetModules();
  for (const key of ENV_KEYS) vi.stubEnv(key, env[key] ?? "");
  return import("../apps/web/src/lib/archive-store.js");
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("archive store config", () => {
  it("falls back to the scan row when no bucket is configured", async () => {
    const store = await loadStore();
    expect(store.archiveBackend()).toBe("db");
    expect(store.archiveStoreConfigured()).toBe(false);
  });

  it("requires the bucket, the key id and the secret together", async () => {
    expect((await loadStore({ ARCHIVE_S3_BUCKET: "b" })).archiveBackend()).toBe("db");
    expect(
      (
        await loadStore({
          ARCHIVE_S3_BUCKET: "b",
          ARCHIVE_S3_ACCESS_KEY_ID: "id",
        })
      ).archiveBackend()
    ).toBe("db");
  });

  it("switches to object storage on a complete config, with a default region", async () => {
    const store = await loadStore({
      ARCHIVE_S3_BUCKET: "b",
      ARCHIVE_S3_ACCESS_KEY_ID: "id",
      ARCHIVE_S3_SECRET_ACCESS_KEY: "secret",
    });
    expect(store.archiveBackend()).toBe("s3");
    expect(store.archiveStoreConfigured()).toBe(true);
  });

  it("mints an unguessable key per upload", async () => {
    const store = await loadStore();
    const a = store.archiveKey();
    const b = store.archiveKey();
    expect(a).toMatch(/^scans\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.zip$/);
    expect(a).not.toBe(b);
  });

  it("no-ops the delete when nothing is configured", async () => {
    const store = await loadStore();
    await expect(store.deleteArchive("scans/x.zip")).resolves.toBeUndefined();
  });
});

describe("archive wiring", () => {
  it("uploads before inserting, and stores only the key", async () => {
    const lib = await src("../apps/web/src/lib/scans.ts");
    const body = lib.slice(lib.indexOf("export async function createScan"));
    expect(body.indexOf("putArchive(")).toBeGreaterThan(-1);
    expect(body.indexOf("putArchive(")).toBeLessThan(body.indexOf("data.scans.createGated("));
    expect(body).toContain("archiveKey: key");
    // Without S3 the bytes go to Convex storage, never inline on the row.
    expect(body).toContain("archiveStorageId: storageId");
    expect(body).toContain("data.chunks.put(input.archive)");
    // A failed insert must not leave the object behind.
    expect(body).toContain("deleteArchive(key)");
  });

  it("deletes the object from every path that removes a run", async () => {
    const lib = await src("../apps/web/src/lib/scans.ts");
    for (const fn of ["purgeSupersededRuns", "deleteScan"]) {
      const body = lib.slice(lib.indexOf(`export async function ${fn}`)).split("\n}\n")[0] ?? "";
      expect(body, `${fn} must delete stored objects`).toContain("deleteArchive(");
    }
  });

  it("reads the archive back and clears both copies when the scan ends", async () => {
    const pipeline = await src("../apps/web/src/lib/pipeline/index.ts");
    // Three sources, in priority order: chunk slices, Convex storage, S3.
    expect(pipeline).toContain("data.scans.archiveUrl(scanId)");
    expect(pipeline).toContain("getArchive(scan.archiveKey)");
    expect(pipeline).toContain("deleteArchive(storedArchiveKey)");
    expect(pipeline).toContain("data.scans.clearArchive(scanId)");
  });

  it("tells the visitor when storage rejected the upload", async () => {
    const route = await src("../apps/web/src/app/api/scans/route.ts");
    expect(route).toContain("err instanceof ArchiveStoreError");
    expect(route).toMatch(/503/);
  });

  it("the disk-headroom pre-check is a LOCAL guard, not a serverless one", async () => {
    // Measured live: the statfs gate read the function's own read-only task
    // volume (process.cwd()) and 507'd small uploads the remote database had
    // ample room for — the gate guarded a filesystem the archive never
    // touches on Vercel. It must stay for local dev (a local Postgres data
    // dir genuinely fills the machine's disk) and yield on the serverless
    // host, where the failing-write catch below is the honest guard.
    const route = await src("../apps/web/src/app/api/scans/route.ts");
    const gate = route.slice(
      route.indexOf("async function hasRoomFor"),
      route.indexOf("const NO_ROOM")
    );
    expect(gate).toContain('if (process.env.VERCEL) return true;');
    expect(gate).toContain("STORAGE_HEADROOM");
    // The write keeps its own failure language: a rejected store still
    // answers NO_ROOM, whatever volume rejected it.
    expect(route).toContain("NO_ROOM, 507");
  });

  it("has the column the code writes", async () => {
    const schema = await readFile(
      new URL("../convex/schema.ts", import.meta.url),
      "utf8"
    );
    expect(schema).toContain("archiveKey: v.optional(v.string())");
    expect(schema).toContain('archiveStorageId: v.optional(v.id("_storage"))');
  });
});

describe("archive sweep", () => {
  const sweep = "../apps/web/src/app/api/cron/archive-sweep/route.ts";

  it("fails closed: no secret means no endpoint", async () => {
    const route = await src(sweep);
    expect(route).toContain("process.env.CRON_SECRET");
    expect(route).toContain("timingSafeEqual");
    // The 503 must come before any database read: an unset secret can never
    // reach the work list.
    expect(route.indexOf("cron_secret_unset")).toBeLessThan(route.indexOf("listArchiveKeys("));
    expect(route).toContain("401");
  });

  it("deletes the object before clearing the pointer, so a failure retries", async () => {
    const route = await src(sweep);
    const remove = route.indexOf("deleteArchive(row.archiveKey)");
    const clear = route.indexOf("clearArchive(row.id)");
    expect(remove).toBeGreaterThan(-1);
    expect(clear).toBeGreaterThan(remove);
  });

  it("sweeps only terminal rows that still hold a key", async () => {
    // A live run's object is still its input; the reaper fails stale rows
    // first, and only then are their keys collectable.
    const fn = await src("../convex/functions/scans.ts");
    const query = fn.slice(
      fn.indexOf("export const listArchiveKeys"),
      fn.indexOf("export const updateStatus")
    );
    expect(query).toContain('["done", "failed"]');
    expect(query).toContain('gte("archiveKey", "")');
    expect(query).toContain(".take(perStatus)");
    const schema = await src("../convex/schema.ts");
    expect(schema).toContain('.index("by_status_archive", ["status", "archiveKey"])');
  });

  it("is scheduled alongside the daily health ping", async () => {
    const vercel = JSON.parse(
      await readFile(new URL("../apps/web/vercel.json", import.meta.url), "utf8")
    ) as { crons: Array<{ path: string; schedule: string }> };
    expect(vercel.crons).toContainEqual({
      path: "/api/cron/archive-sweep",
      schedule: "30 6 * * *",
    });
  });
});
