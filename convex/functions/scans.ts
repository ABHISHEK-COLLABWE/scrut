import { v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, internalQuery } from "../_generated/server";

/**
 * Scan rows and everything that must move with them.
 *
 * Relations that Postgres enforced with foreign keys and ON DELETE CASCADE are
 * explicit here, in the same mutation as the parent delete — Convex has no
 * cascades, so `deleteWithChildren` is the only delete path children survive.
 */

const statusFields = {
  status: v.optional(v.string()),
  error: v.optional(v.union(v.string(), v.null())),
  riskScore: v.optional(v.union(v.number(), v.null())),
  verdictSummary: v.optional(v.union(v.string(), v.null())),
  stats: v.optional(v.record(v.string(), v.any())),
  startedAt: v.optional(v.union(v.number(), v.null())),
  finishedAt: v.optional(v.union(v.number(), v.null())),
  archiveKey: v.optional(v.union(v.string(), v.null())),
  archiveStorageId: v.optional(v.union(v.id("_storage"), v.null())),
  archiveBytes: v.optional(v.number()),
};

export const create = internalMutation({
  args: {
    ownerId: v.string(),
    sourceName: v.string(),
    sourceKind: v.string(),
    status: v.string(),
    archiveKey: v.optional(v.string()),
    archiveStorageId: v.optional(v.id("_storage")),
    archiveBytes: v.optional(v.number()),
  },
  handler: async (ctx, a) => {
    const now = Date.now();
    const id = crypto.randomUUID();
    const docId = await ctx.db.insert("scans", {
      id,
      ownerId: a.ownerId,
      status: a.status,
      sourceName: a.sourceName,
      sourceKind: a.sourceKind,
      archiveKey: a.archiveKey,
      archiveStorageId: a.archiveStorageId,
      archiveBytes: a.archiveBytes,
      createdAt: now,
      updatedAt: now,
    });
    return { docId, id };
  },
});

/**
 * `id` is the public string id, not Convex `_id`, so lookups go through
 * `by_legacy_id` rather than the primary key.
 */
export const get = internalQuery({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    return ctx.db
      .query("scans")
      .withIndex("by_legacy_id", (q) => q.eq("id", id))
      .unique();
  },
});

export const getWithChildren = internalQuery({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const scan = await ctx.db
      .query("scans")
      .withIndex("by_legacy_id", (q) => q.eq("id", id))
      .unique();
    if (!scan) return null;
    const findings = await ctx.db
      .query("findings")
      .withIndex("by_scan_severity", (q) => q.eq("scanId", id))
      .collect();
    const events = await ctx.db
      .query("scan_events")
      .withIndex("by_scan_ts", (q) => q.eq("scanId", id))
      .collect();
    return { scan, findings, events };
  },
});

export const listByOwner = internalQuery({
  args: { ownerId: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, { ownerId, limit }) => {
    const rows = await ctx.db
      .query("scans")
      .withIndex("by_owner_created", (q) => q.eq("ownerId", ownerId))
      .order("desc")
      .take(Math.min(limit ?? 100, 200));
    return rows;
  },
});

/**
 * The dashboard list: every scan plus its findings, in one round trip.
 *
 * Events are deliberately absent: the dashboard never renders them (the
 * transcript has its own SSE route, and the report page reads a single scan),
 * and attaching a per-scan transcript made this the largest read in the app —
 * N+1 that scaled with run length as well as scan count.
 */
export const listByOwnerWithChildren = internalQuery({
  args: { ownerId: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, { ownerId, limit }) => {
    const scans = await ctx.db
      .query("scans")
      .withIndex("by_owner_created", (q) => q.eq("ownerId", ownerId))
      .order("desc")
      .take(Math.min(limit ?? 100, 200));
    return Promise.all(
      scans.map(async (scan) => ({
        scan,
        findings: await ctx.db
          .query("findings")
          .withIndex("by_scan_severity", (q) => q.eq("scanId", scan.id))
          .collect(),
      }))
    );
  },
});

export const countCompleted = internalQuery({
  args: { ownerId: v.string(), since: v.optional(v.number()) },
  handler: async (ctx, { ownerId, since }) => {
    // The index narrows the scan to this owner's `done` rows (and, when a
    // window is given, only those created inside it) before anything is read.
    const rows = await ctx.db
      .query("scans")
      .withIndex("by_owner_status_created", (q) =>
        q.eq("ownerId", ownerId).eq("status", "done").gte("createdAt", since ?? 0)
      )
      .collect();
    return rows.length;
  },
});

export const countByStatus = internalQuery({
  args: { status: v.string() },
  handler: async (ctx, { status }) => {
    const rows = await ctx.db
      .query("scans")
      .withIndex("by_status", (q) => q.eq("status", status))
      .collect();
    return rows.length;
  },
});

/** Oldest `updatedAt` among rows in a status — the stuck-scan census. */
export const oldestUpdatedAt = internalQuery({
  args: { status: v.string() },
  handler: async (ctx, { status }) => {
    // Index order is (status, updatedAt) ascending, so the first row is the
    // oldest; nothing else in the status has to be read.
    const row = await ctx.db
      .query("scans")
      .withIndex("by_status_updated", (q) => q.eq("status", status))
      .first();
    return row?.updatedAt ?? null;
  },
});

export const findUploadingByOwner = internalQuery({
  args: { ownerId: v.string() },
  handler: async (ctx, { ownerId }) => {
    const row = await ctx.db
      .query("scans")
      .withIndex("by_owner_status_created", (q) =>
        q.eq("ownerId", ownerId).eq("status", "uploading")
      )
      .order("desc")
      .first();
    return row ?? null;
  },
});

export const findStale = internalQuery({
  args: {
    statuses: v.array(v.string()),
    updatedBefore: v.number(),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, { statuses, updatedBefore, limit }) => {
    const cap = limit ?? 200;
    const out: Doc<"scans">[] = [];
    for (const status of statuses) {
      const remaining = cap - out.length;
      if (remaining === 0) break;
      // Only rows already past the cutoff come back, oldest first.
      const rows = await ctx.db
        .query("scans")
        .withIndex("by_status_updated", (q) =>
          q.eq("status", status).lt("updatedAt", updatedBefore)
        )
        .take(remaining);
      out.push(...rows);
    }
    return out;
  },
});

export const updateStatus = internalMutation({
  args: { id: v.string(), ...statusFields },
  handler: async (ctx, a) => {
    const row = await ctx.db
      .query("scans")
      .withIndex("by_legacy_id", (q) => q.eq("id", a.id))
      .unique();
    if (!row) return false;
    await ctx.db.patch(row._id, {
      ...(a.status !== undefined ? { status: a.status } : {}),
      ...(a.error !== undefined ? { error: a.error ?? undefined } : {}),
      ...(a.riskScore !== undefined ? { riskScore: a.riskScore ?? undefined } : {}),
      ...(a.verdictSummary !== undefined
        ? { verdictSummary: a.verdictSummary ?? undefined }
        : {}),
      ...(a.stats !== undefined ? { stats: a.stats } : {}),
      ...(a.startedAt !== undefined ? { startedAt: a.startedAt ?? undefined } : {}),
      ...(a.finishedAt !== undefined ? { finishedAt: a.finishedAt ?? undefined } : {}),
      ...(a.archiveKey !== undefined ? { archiveKey: a.archiveKey ?? undefined } : {}),
      ...(a.archiveStorageId !== undefined
        ? { archiveStorageId: a.archiveStorageId ?? undefined }
        : {}),
      ...(a.archiveBytes !== undefined ? { archiveBytes: a.archiveBytes } : {}),
      updatedAt: Date.now(),
    });
    return true;
  },
});

/**
 * A time-limited download URL for the scan's stored archive, if it has one.
 *
 * The pipeline fetches the bytes over HTTP because a Convex query cannot return
 * megabytes, and the document field cap (1 MiB) rules out storing them inline.
 */
export const archiveUrl = internalQuery({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const row = await ctx.db
      .query("scans")
      .withIndex("by_legacy_id", (q) => q.eq("id", id))
      .unique();
    if (!row?.archiveStorageId) return null;
    return ctx.storage.getUrl(row.archiveStorageId);
  },
});

/**
 * Drop the stored archive and its pointers once the scan is terminal.
 *
 * Keeping a copy of someone's source (and its secrets) past the run is a
 * liability, so the pipeline calls this in its `finally`.
 */
export const clearArchive = internalMutation({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    const row = await ctx.db
      .query("scans")
      .withIndex("by_legacy_id", (q) => q.eq("id", id))
      .unique();
    if (!row) return false;
    if (row.archiveStorageId) await ctx.storage.delete(row.archiveStorageId).catch(() => {});
    await ctx.db.patch(row._id, {
      archiveKey: undefined,
      archiveStorageId: undefined,
      updatedAt: Date.now(),
    });
    return true;
  },
});

/** Free-allowance gate uses the same "done today" read as the Postgres query. */
export const countDoneSince = internalQuery({
  args: { ownerId: v.string(), since: v.number() },
  handler: async (ctx, { ownerId, since }) => {
    const rows = await ctx.db
      .query("scans")
      .withIndex("by_owner_created", (q) => q.eq("ownerId", ownerId))
      .collect();
    return rows.filter((r) => r.status === "done" && r.createdAt >= since).length;
  },
});

async function deleteChildren(ctx: { db: any; storage: any }, scanId: string) {
  for (const table of ["findings", "scan_events"] as const) {
    const rows =
      table === "findings"
        ? await ctx.db
            .query("findings")
            .withIndex("by_scan_severity", (q: any) => q.eq("scanId", scanId))
            .collect()
        : await ctx.db
            .query("scan_events")
            .withIndex("by_scan_ts", (q: any) => q.eq("scanId", scanId))
            .collect();
    for (const row of rows) await ctx.db.delete(row._id);
  }
  const chunks = await ctx.db
    .query("scan_chunks")
    .withIndex("by_scan_seq", (q: any) => q.eq("scanId", scanId))
    .collect();
  for (const chunk of chunks) {
    await ctx.storage.delete(chunk.storageId).catch(() => {});
    await ctx.db.delete(chunk._id);
  }
}

export const deleteOne = internalMutation({
  args: { id: v.string(), ownerId: v.optional(v.string()) },
  handler: async (ctx, { id, ownerId }) => {
    const row = await ctx.db
      .query("scans")
      .withIndex("by_legacy_id", (q) => q.eq("id", id))
      .unique();
    if (!row || (ownerId && row.ownerId !== ownerId)) return { ok: false, reason: "missing" };
    if (row.status === "queued" || row.status === "running") {
      return { ok: false, reason: "running" };
    }
    await deleteChildren(ctx, id);
    if (row.archiveStorageId) await ctx.storage.delete(row.archiveStorageId).catch(() => {});
    await ctx.db.delete(row._id);
    return { ok: true, reason: "deleted", archiveKey: row.archiveKey ?? null };
  },
});

/**
 * Purge superseded runs: the caller decides which ids are duplicates, this
 * mutation only removes them if they are still terminal and still owned by
 * that account. Returns the deleted archive keys so S3 objects can follow.
 */
export const deleteTerminal = internalMutation({
  args: { ids: v.array(v.string()), ownerId: v.string() },
  handler: async (ctx, { ids, ownerId }) => {
    const removed: string[] = [];
    for (const id of ids) {
      const row = await ctx.db
        .query("scans")
        .withIndex("by_legacy_id", (q) => q.eq("id", id))
        .unique();
      if (!row || row.ownerId !== ownerId) continue;
      if (row.status !== "done" && row.status !== "failed") continue;
      await deleteChildren(ctx, id);
      if (row.archiveStorageId) await ctx.storage.delete(row.archiveStorageId).catch(() => {});
      await ctx.db.delete(row._id);
      removed.push(row.archiveKey ?? "");
    }
    return removed.filter(Boolean);
  },
});

/** Reaper path: flip stale rows to failed without deleting them. */export const failStale = internalMutation({
  args: { ids: v.array(v.string()), error: v.string() },
  handler: async (ctx, { ids, error }) => {
    let count = 0;
    for (const id of ids) {
      const row = await ctx.db
        .query("scans")
        .withIndex("by_legacy_id", (q) => q.eq("id", id))
        .unique();
      if (!row || (row.status !== "queued" && row.status !== "running")) continue;
      await ctx.db.patch(row._id, { status: "failed", error, finishedAt: Date.now(), updatedAt: Date.now() });
      const chunks = await ctx.db
        .query("scan_chunks")
        .withIndex("by_scan_seq", (q) => q.eq("scanId", id))
        .collect();
      for (const chunk of chunks) {
        await ctx.storage.delete(chunk.storageId).catch(() => {});
        await ctx.db.delete(chunk._id);
      }
      count++;
    }
    return count;
  },
});

/** Abandoned chunked intakes: delete outright, children included. */
export const deleteManyStale = internalMutation({
  args: { ids: v.array(v.string()), expectedStatus: v.string() },
  handler: async (ctx, { ids, expectedStatus }) => {
    let count = 0;
    for (const id of ids) {
      const row = await ctx.db
        .query("scans")
        .withIndex("by_legacy_id", (q) => q.eq("id", id))
        .unique();
      if (!row || row.status !== expectedStatus) continue;
      await deleteChildren(ctx, id);
      if (row.archiveStorageId) await ctx.storage.delete(row.archiveStorageId).catch(() => {});
      await ctx.db.delete(row._id);
      count++;
    }
    return count;
  },
});
