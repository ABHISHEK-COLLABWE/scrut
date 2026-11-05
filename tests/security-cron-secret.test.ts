import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The archive sweep is an unauthenticated-sounding URL that deletes storage
 * objects. Its only gate is CRON_SECRET, so the tests pin the gate itself:
 * unset secret fails closed, a wrong secret of the same length is still
 * rejected (the timing-safe compare must not throw and accept), and no delete
 * is attempted before the header passes.
 */

const h = vi.hoisted(() => ({
  db: {
    scans: {
      listArchiveKeys: vi.fn(),
      clearArchive: vi.fn(),
    },
  },
  store: {
    archiveStoreConfigured: vi.fn(),
    deleteArchive: vi.fn(),
  },
}));

vi.mock("@vibesec/db", () => ({ data: h.db }));
vi.mock("@/lib/archive-store", () => h.store);

const route = await import("../apps/web/src/app/api/cron/archive-sweep/route");

const SECRET = "cron-secret-for-tests";
let savedSecret: string | undefined;

beforeEach(() => {
  savedSecret = process.env.CRON_SECRET;
  process.env.CRON_SECRET = SECRET;
  h.db.scans.listArchiveKeys.mockReset().mockResolvedValue([]);
  h.db.scans.clearArchive.mockReset().mockResolvedValue(undefined);
  h.store.archiveStoreConfigured.mockReset().mockReturnValue(true);
  h.store.deleteArchive.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  if (savedSecret === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = savedSecret;
  vi.restoreAllMocks();
});

const call = (authorization?: string) =>
  route.GET(
    new Request("http://x/api/cron/archive-sweep", {
      headers: authorization ? { authorization } : {},
    })
  );

describe("cron secret gate", () => {
  it("fails closed when the secret is unset — even with a plausible header", async () => {
    delete process.env.CRON_SECRET;

    const res = await call("Bearer anything");

    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "cron_secret_unset" });
    expect(h.db.scans.listArchiveKeys).not.toHaveBeenCalled();
    expect(h.store.deleteArchive).not.toHaveBeenCalled();
  });

  it("refuses a missing Authorization header", async () => {
    const res = await call();
    expect(res.status).toBe(401);
    expect(h.db.scans.listArchiveKeys).not.toHaveBeenCalled();
  });

  it("refuses a wrong secret of the same length (no timingSafeEqual throw path)", async () => {
    const res = await call(`Bearer ${"x".repeat(SECRET.length)}`);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
    expect(h.db.scans.listArchiveKeys).not.toHaveBeenCalled();
  });

  it("refuses a wrong secret of a different length", async () => {
    const res = await call("Bearer short");
    expect(res.status).toBe(401);
    expect(h.db.scans.listArchiveKeys).not.toHaveBeenCalled();
  });

  it("refuses a bare secret without the Bearer scheme", async () => {
    const res = await call(SECRET);
    expect(res.status).toBe(401);
  });
});

describe("sweep behaviour behind the gate", () => {
  it("deletes the object before clearing the key, row by row", async () => {
    h.db.scans.listArchiveKeys.mockResolvedValue([
      { id: "scan_1", archiveKey: "archives/1.zip" },
      { id: "scan_2", archiveKey: "archives/2.zip" },
    ]);

    const res = await call(`Bearer ${SECRET}`);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({ ok: true, seen: 2, swept: 2 });
    expect(h.store.deleteArchive).toHaveBeenNthCalledWith(1, "archives/1.zip");
    expect(h.db.scans.clearArchive).toHaveBeenNthCalledWith(1, "scan_1");
    expect(h.store.deleteArchive.mock.invocationCallOrder[0]).toBeLessThan(
      h.db.scans.clearArchive.mock.invocationCallOrder[0]!
    );
  });

  it("keeps the key when the object delete fails, so the next run retries", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    h.db.scans.listArchiveKeys.mockResolvedValue([{ id: "scan_1", archiveKey: "archives/1.zip" }]);
    h.store.deleteArchive.mockRejectedValue(new Error("S3 said no"));

    const res = await call(`Bearer ${SECRET}`);
    const body = await res.json();

    expect(body).toEqual({ ok: true, seen: 1, swept: 0 });
    expect(h.db.scans.clearArchive).not.toHaveBeenCalled();
  });

  it("does not read keys when no archive store is configured", async () => {
    h.store.archiveStoreConfigured.mockReturnValue(false);

    const res = await call(`Bearer ${SECRET}`);
    const body = await res.json();

    expect(body).toEqual({ ok: true, swept: 0, reason: "no_archive_store" });
    expect(h.db.scans.listArchiveKeys).not.toHaveBeenCalled();
  });
});
