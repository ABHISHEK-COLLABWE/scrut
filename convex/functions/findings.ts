import { v } from "convex/values";
import { internalMutation, internalQuery } from "../_generated/server";

/**
 * Findings are replaced wholesale at the end of a scan and removed singly from
 * the report. Every ownership decision walks finding → scan → owner inside the
 * same transaction, so a guessed finding id cannot reach another account.
 */

const findingInput = v.object({
  severity: v.string(),
  title: v.string(),
  whatIsWrong: v.optional(v.string()),
  whyItMatters: v.optional(v.string()),
  howToFix: v.optional(v.string()),
  attackType: v.optional(v.string()),
  cwe: v.optional(v.string()),
  path: v.optional(v.string()),
  lines: v.optional(v.string()),
  source: v.string(),
  confidence: v.optional(v.number()),
  reasoning: v.optional(v.string()),
  exploitPath: v.optional(v.string()),
  remediation: v.optional(v.string()),
  dedupeKey: v.string(),
  models: v.array(v.string()),
  corroboration: v.optional(v.number()),
});

/** One transaction: drop the old report, write the new one. */
export const replaceAll = internalMutation({
  args: { scanId: v.string(), findings: v.array(findingInput) },
  handler: async (ctx, { scanId, findings }) => {
    const old = await ctx.db
      .query("findings")
      .withIndex("by_scan_severity", (q) => q.eq("scanId", scanId))
      .collect();
    for (const row of old) await ctx.db.delete(row._id);
    const seen = new Set<string>();
    let inserted = 0;
    for (const f of findings) {
      // dedupeKey was a unique constraint in Postgres; keep the same guarantee
      // inside this serializable mutation instead of relying on an index.
      if (seen.has(f.dedupeKey)) continue;
      seen.add(f.dedupeKey);
      await ctx.db.insert("findings", {
        id: crypto.randomUUID(),
        scanId,
        ...f,
        disputed: false,
      });
      inserted++;
    }
    return inserted;
  },
});

export const getById = internalQuery({
  args: { id: v.string() },
  handler: async (ctx, { id }) => {
    return ctx.db
      .query("findings")
      .withIndex("by_legacy_id", (q) => q.eq("id", id))
      .unique();
  },
});

export const deleteOne = internalMutation({
  args: { findingId: v.string(), ownerId: v.string() },
  handler: async (ctx, { findingId, ownerId }) => {
    const finding = await ctx.db
      .query("findings")
      .withIndex("by_legacy_id", (q) => q.eq("id", findingId))
      .unique();
    if (!finding) return false;
    const scan = await ctx.db
      .query("scans")
      .withIndex("by_legacy_id", (q) => q.eq("id", finding.scanId))
      .unique();
    if (!scan || scan.ownerId !== ownerId) return false;
    await ctx.db.delete(finding._id);
    return true;
  },
});

export const deleteAllForOwner = internalMutation({
  args: { ownerId: v.string() },
  handler: async (ctx, { ownerId }) => {
    const scans = await ctx.db
      .query("scans")
      .withIndex("by_owner_created", (q) => q.eq("ownerId", ownerId))
      .collect();
    let count = 0;
    for (const scan of scans) {
      const rows = await ctx.db
        .query("findings")
        .withIndex("by_scan_severity", (q) => q.eq("scanId", scan.id))
        .collect();
      for (const row of rows) {
        await ctx.db.delete(row._id);
        count++;
      }
    }
    return count;
  },
});

export const dispute = internalMutation({
  args: { findingId: v.string(), ownerId: v.string(), reason: v.string() },
  handler: async (ctx, { findingId, ownerId, reason }) => {
    const finding = await ctx.db
      .query("findings")
      .withIndex("by_legacy_id", (q) => q.eq("id", findingId))
      .unique();
    if (!finding) return false;
    const scan = await ctx.db
      .query("scans")
      .withIndex("by_legacy_id", (q) => q.eq("id", finding.scanId))
      .unique();
    if (!scan || scan.ownerId !== ownerId) return false;
    await ctx.db.patch(finding._id, {
      disputed: true,
      disputeReason: reason.slice(0, 500),
    });
    return true;
  },
});
