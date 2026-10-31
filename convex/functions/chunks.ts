import { v } from "convex/values";
import type { MutationCtx } from "../_generated/server";
import { internalMutation, internalQuery } from "../_generated/server";

/**
 * Upload slices live in `_storage`, not in documents.
 *
 * A document field caps at ~1 MiB, while the transport slices at 3.5 MiB, so
 * each slice is a storage object plus a small metadata row. The metadata row is
 * the ordering/idempotency record; the object is the bytes.
 */

/**
 * Each accepted slice is also a heartbeat. The reaper deletes `uploading` rows
 * whose `updatedAt` is older than its budget, so without this touch a slow
 * upload of a large archive would be collected mid-flight.
 *
 * Returns the row so the caller can decide in the SAME transaction whether the
 * slice may land: a chunk racing an init's "last wins" sweep would otherwise
 * insert a metadata row and a blob for a scan that no longer exists, and
 * nothing collects those (the scan delete and the reaper both start from the
 * scan row).
 */
async function touchUploading(ctx: MutationCtx, scanId: string, now: number) {
  const scan = await ctx.db
    .query("scans")
    .withIndex("by_legacy_id", (q) => q.eq("id", scanId))
    .unique();
  if (scan?.status === "uploading") {
    await ctx.db.patch(scan._id, { updatedAt: now });
  }
  return scan;
}

/** Mint a one-blob upload URL. Bearer grant: whoever holds it can upload once. */
export const uploadUrl = internalMutation({
  args: {},
  handler: async (ctx) => ctx.storage.generateUploadUrl(),
});

/**
 * Collect a blob that never got attached to a row.
 *
 * Archives are uploaded before the scan insert, so an insert the day gate
 * refuses — or one that throws — would otherwise leave the bytes in storage
 * with nothing referencing them, and every collector starts from a row.
 */
export const discard = internalMutation({
  args: { storageId: v.id("_storage") },
  handler: async (ctx, { storageId }) => {
    await ctx.storage.delete(storageId).catch(() => {});
  },
});

export const add = internalMutation({
  args: {
    scanId: v.string(),
    seq: v.number(),
    storageId: v.id("_storage"),
    size: v.number(),
  },
  handler: async (ctx, a) => {
    const now = Date.now();
    // The row must still be THIS upload's live intake. A chunk that read the
    // row just before init's "last wins" sweep deleted it would otherwise
    // leave a blob and a metadata row no scan references.
    const scan = await touchUploading(ctx, a.scanId, now);
    if (!scan || scan.status !== "uploading") {
      await ctx.storage.delete(a.storageId).catch(() => {});
      return { status: "rejected" as const };
    }
    const existing = await ctx.db
      .query("scan_chunks")
      .withIndex("by_scan_seq", (q) => q.eq("scanId", a.scanId).eq("seq", a.seq))
      .unique();
    if (existing) {
      // A retried slice that already landed: the duplicate's bytes are
      // unreferenced, so collect them rather than leak.
      await ctx.storage.delete(a.storageId).catch(() => {});
      return { status: "duplicate" as const };
    }
    await ctx.db.insert("scan_chunks", {
      id: crypto.randomUUID(),
      scanId: a.scanId,
      seq: a.seq,
      storageId: a.storageId,
      size: a.size,
      createdAt: now,
    });
    return { status: "landed" as const };
  },
});

export const list = internalQuery({
  args: { scanId: v.string() },
  handler: async (ctx, { scanId }) => {
    const rows = await ctx.db
      .query("scan_chunks")
      .withIndex("by_scan_seq", (q) => q.eq("scanId", scanId))
      .collect();
    return rows.map((r) => ({ seq: r.seq, size: r.size, storageId: r.storageId }));
  },
});

/** Download URLs for assembly — minted per call, never stored. */
export const listWithUrls = internalQuery({
  args: { scanId: v.string() },
  handler: async (ctx, { scanId }) => {
    const rows = await ctx.db
      .query("scan_chunks")
      .withIndex("by_scan_seq", (q) => q.eq("scanId", scanId))
      .collect();
    const out = [];
    for (const r of rows) {
      const url = await ctx.storage.getUrl(r.storageId);
      out.push({ seq: r.seq, size: r.size, storageId: r.storageId, url });
    }
    return out;
  },
});

export const finalize = internalMutation({
  args: { scanId: v.string(), archiveBytes: v.number() },
  handler: async (ctx, { scanId, archiveBytes }) => {
    const rows = await ctx.db
      .query("scan_chunks")
      .withIndex("by_scan_seq", (q) => q.eq("scanId", scanId))
      .collect();
    if (rows.length === 0) return { ok: false, reason: "empty" as const };
    if (rows.some((r, i) => r.seq !== i)) return { ok: false, reason: "gap" as const };
    const scan = await ctx.db
      .query("scans")
      .withIndex("by_legacy_id", (q) => q.eq("id", scanId))
      .unique();
    if (!scan) return { ok: false, reason: "missing" as const };
    // The transition is the concurrency guard, not a formality: the route's
    // read-then-act let two concurrent finalizes both start a pipeline on one
    // scan id, and both pipelines share one work directory — the first one to
    // finish deletes the tree the second is still reading. Exactly one caller
    // may see `uploading` here, because mutations are serializable.
    if (scan.status !== "uploading") return { ok: false, reason: "not-uploading" as const };
    await ctx.db.patch(scan._id, {
      status: "queued",
      archiveBytes,
      updatedAt: Date.now(),
    });
    return { ok: true, reason: "queued" as const };
  },
});

/** Delete every slice of one scan — storage objects first, then metadata. */
export const removeByScan = internalMutation({
  args: { scanId: v.string() },
  handler: async (ctx, { scanId }) => {
    const rows = await ctx.db
      .query("scan_chunks")
      .withIndex("by_scan_seq", (q) => q.eq("scanId", scanId))
      .collect();
    for (const row of rows) {
      await ctx.storage.delete(row.storageId).catch(() => {});
      await ctx.db.delete(row._id);
    }
    return rows.length;
  },
});
