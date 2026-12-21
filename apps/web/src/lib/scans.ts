import { revalidateTag, unstable_cache } from "next/cache";
import {
  data,
  type EventRow,
  type FindingRow,
  type ScanRow,
  type ScanWithChildren,
} from "@scrut/db";
import { reviveScanDates } from "./scan-dates";
import {
  archiveKey,
  archiveStoreConfigured,
  deleteArchive,
  putArchive,
} from "./archive-store";
import { enrichFinding, type Finding as CoreFinding, type Severity, type Source } from "@scrut/core";

/**
 * Convex-backed scan store — the replacement for the in-memory mock store.
 *
 * The record shape deliberately mirrors what the report UI already renders, so
 * every finding carries the plain-English trio and an attack type.
 */

export interface ScanRecord {
  id: string;
  ownerId: string;
  status: string;
  sourceName: string;
  sourceKind: string;
  riskScore: number | null;
  verdictSummary: string | null;
  error: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  /** Free-form pipeline stats; carries `panel` and `panelSize` for scans run with a model panel. */
  stats: unknown;
  findings: FindingRecord[];
  events: EventRecord[];
}

export interface FindingRecord {
  id: string;
  scanId: string;
  severity: string;
  title: string;
  // Always populated: see the enrichment in toFinding(). The report must never
  // render a row that is only a CWE and a file path.
  whatIsWrong: string;
  whyItMatters: string;
  howToFix: string;
  attackType: string;
  cwe: string | null;
  path: string | null;
  lines: string | null;
  source: string;
  confidence: number | null;
  reasoning: string | null;
  exploitPath: string | null;
  remediation: string | null;
  dedupeKey: string;
  /** Which models independently reported this; empty when no panel ran. */
  models: string[];
  /** How many models reported it. Null means the panel never ran. */
  corroboration: number | null;
  disputed: boolean;
  disputeReason: string | null;
}

export interface EventRecord {
  id: string;
  scanId: string;
  ts: Date;
  agent: string;
  level: string;
  message: string;
  meta: unknown;
}

function toFinding(f: FindingRow): FindingRecord {
  // The worker writes the plain-English layer, but rows can legitimately be
  // missing it (an older scan, an analyst that returned only a title). Deriving
  // it again on read is cheap and makes the "readable report" promise hold for
  // every row the UI can possibly load.
  const enriched = enrichFinding({
    severity: f.severity as Severity,
    title: f.title,
    cwe: f.cwe,
    path: f.path,
    lines: f.lines,
    source: f.source as Source,
    confidence: f.confidence,
    reasoning: f.reasoning,
    exploitPath: f.exploitPath,
    remediation: f.remediation,
    dedupeKey: f.dedupeKey,
    whatIsWrong: f.whatIsWrong,
    whyItMatters: f.whyItMatters,
    howToFix: f.howToFix,
  } as CoreFinding);

  return {
    id: f.id,
    scanId: f.scanId,
    severity: f.severity,
    title: f.title,
    whatIsWrong: enriched.whatIsWrong,
    whyItMatters: enriched.whyItMatters,
    howToFix: enriched.howToFix,
    attackType: f.attackType ?? enriched.attackType,
    cwe: f.cwe,
    path: f.path,
    lines: f.lines,
    source: f.source,
    confidence: f.confidence,
    reasoning: f.reasoning,
    exploitPath: f.exploitPath,
    remediation: f.remediation,
    dedupeKey: f.dedupeKey,
    models: f.models,
    corroboration: f.corroboration,
    disputed: f.disputed,
    disputeReason: f.disputeReason,
  };
}

function toEvent(e: EventRow): EventRecord {
  return {
    id: e.id,
    scanId: e.scanId,
    ts: e.ts,
    agent: e.agent,
    level: e.level,
    message: e.message,
    meta: e.meta,
  };
}

function toScan(scan: ScanWithChildren): ScanRecord {
  return {
    id: scan.scan.id,
    ownerId: scan.scan.ownerId,
    status: scan.scan.status,
    sourceName: scan.scan.sourceName,
    sourceKind: scan.scan.sourceKind,
    riskScore: scan.scan.riskScore,
    verdictSummary: scan.scan.verdictSummary,
    error: scan.scan.error,
    createdAt: scan.scan.createdAt,
    startedAt: scan.scan.startedAt,
    finishedAt: scan.scan.finishedAt,
    stats: scan.scan.stats,
    findings: scan.findings.map(toFinding),
    events: scan.events.map(toEvent),
  };
}

/** One project, one current run: a re-upload of the same project replaces the
    earlier runs instead of stacking a second card with the same name.

    "Same project" is the source name, lightly normalized — browsers append
    " (1)" when a file is saved twice and the copy and its original are one
    project; "scrut-live" and "scrut-live2" are two projects. Only terminal
    runs (done / failed) are removable, so a sweep never severs a worker still
    writing into a live run, and only runs older than the keeper die, so an
    interleaved pair of live runs can never delete the newer one. */
export function normalizeProjectName(name: string): string {
  return name.trim().toLowerCase().replace(/\s*\(\d+\)$/, "").trim();
}

/** Runs removed per Convex call — bounded by the transaction's budget. */
const SUPERSEDE_BATCH = 10;

/** Deletes the owner's terminal runs of this project older than `keep` —
    the runs the keeper supersedes. Findings and events cascade off the row. */
export async function purgeSupersededRuns(keep: {
  id: string;
  ownerId: string;
  sourceName: string;
  createdAt: Date;
}): Promise<number> {
  const target = normalizeProjectName(keep.sourceName);
  const rows = await data.scans.list(keep.ownerId);
  const doomed = rows.filter(
    (r) =>
      r.id !== keep.id &&
      (r.status === "done" || r.status === "failed") &&
      r.createdAt < keep.createdAt &&
      normalizeProjectName(r.sourceName) === target
  );
  const ids = doomed.map((r) => r.id);
  if (ids.length === 0) return 0;
  // Each delete is one Convex transaction that also reads that run's findings,
  // events and slices. A mutation has a bounded read/write budget, so a sweep
  // of a hundred terminal runs and their transcripts can exceed it — and the
  // whole sweep would fail as one. Batches keep every call inside the budget;
  // a refusal now costs one batch instead of the list.
  const keys: string[] = [];
  for (let at = 0; at < ids.length; at += SUPERSEDE_BATCH) {
    // The mutation refuses rows that are no longer terminal or that belong to
    // a different owner, and hands back the S3 keys it orphaned.
    keys.push(
      ...(await data.scans.deleteTerminal(ids.slice(at, at + SUPERSEDE_BATCH), keep.ownerId))
    );
  }
  // A terminal run normally cleared its object already; a key surviving here
  // belongs to a run that died before its cleanup, so drop it with the row.
  await Promise.all(
    keys.map((key) =>
      deleteArchive(key).catch((err) =>
        console.error("[scans] orphaned archive", key, err)
      )
    )
  );
  return ids.length;
}

export interface CreateScanInput {
  ownerId: string;
  sourceName: string;
  sourceKind: "zip" | "folder" | "url" | "file";
  archive: Uint8Array;
  /**
   * The admission gate, applied inside the same mutation as the insert. Null
   * when the caller already knows the account is unlimited — while the paywall
   * is switched off. Every scan type (repo, single file, live URL) spends the
   * same allowance slot.
   */
  gate: { since: Date; windowLimit: number } | null;
}

export type CreateScanResult =
  | { ok: true; scan: ScanRecord }
  | { ok: false; reason: "free_limit" | "active_limit" };

export async function createScan(input: CreateScanInput): Promise<CreateScanResult> {
  // Object storage takes the archive out of the database's write path. The key
  // is random and minted before the row exists, so a failed insert leaves at
  // most an orphan object — never a row pointing at an object nobody wrote.
  // URL scans carry an empty archive and store nothing.
  //
  // Without S3 the bytes go to Convex storage: a Convex document field caps at
  // 1 MiB, so multi-megabyte archives cannot live inline on the scan row.
  const key =
    archiveStoreConfigured() && input.archive.byteLength > 0 ? archiveKey() : null;
  if (key) await putArchive(key, input.archive);
  const storageId =
    !key && input.archive.byteLength > 0
      ? await data.chunks.put(input.archive)
      : null;

  // Both copies are collected on any path that does not end in a row.
  const discardBlobs = async () => {
    if (key) {
      await deleteArchive(key).catch((err) =>
        console.error("[scans] orphaned archive", key, err)
      );
    }
    if (storageId) await data.chunks.discard(storageId).catch(() => {});
  };

  let scan: ScanRow;
  try {
    // Every create goes through the gated mutation: the allowance window and
    // the one-active-scan rule are both admission checks, so paid users are
    // not exempt from the backpressure that protects the worker.
    const gated = await data.scans.createGated(
      {
        ownerId: input.ownerId,
        sourceName: input.sourceName,
        sourceKind: input.sourceKind,
        status: "queued",
        archiveKey: key,
        archiveStorageId: storageId,
        archiveBytes: input.archive.byteLength,
      },
      input.gate
        ? { ...input.gate, activeLimit: 1 }
        : { since: new Date(0), windowLimit: Number.MAX_SAFE_INTEGER, activeLimit: 1 }
    );
    if (!gated.ok) {
      await discardBlobs();
      return {
        ok: false,
        reason: gated.reason === "active" ? "active_limit" : "free_limit",
      };
    }
    scan = gated.scan;
  } catch (err) {
    await discardBlobs();
    throw err;
  }
  // The new row IS the project's current scan. Earlier terminal runs of the
  // same project are stacked duplicates of it — gone now, while the upload is
  // still the thing the visitor is waiting on.
  await purgeSupersededRuns({
    id: scan.id,
    ownerId: scan.ownerId,
    sourceName: scan.sourceName,
    createdAt: scan.createdAt,
  }).catch((err) => console.error("[scans] supersede sweep failed:", err));
  dropScanList(scan.ownerId);
  return { ok: true, scan: toScan({ scan, findings: [], events: [] }) };
}

/**
 * One scan with its findings.
 *
 * The transcript is not loaded: the report's SSE stream replays it, so pulling
 * every event here was a full extra read the caller always discarded.
 *
 * Callers must still check ownership before rendering: this is an unscoped
 * lookup, and scan ids are guessable.
 */
export async function getScan(id: string): Promise<ScanRecord | null> {
  const scan = await data.scans.getWithFindings(id);
  return scan ? toScan(scan) : null;
}

/** Newest first. The archive blob is never selected here — it is megabytes. */
export async function listScans(ownerId: string): Promise<ScanRecord[]> {
  const scans = await data.scans.listWithChildren(ownerId, 100);
  return scans.map(toScan);
}

/** The cache tag one owner's dashboard list hangs off. */
export function scanListTag(ownerId: string): string {
  return `scan-list:${ownerId}`;
}

/**
 * `listScans`, cached per owner for the dashboard.
 *
 * This is the most expensive read in the app — every scan with all of its
 * findings and every event, up to a hundred rows — and the dashboard pays it on
 * each load and on each client-side `router.refresh()`. The mutations below drop
 * the tag, so the common paths are exact; the 15s window only bounds how long a
 * path nobody remembered to invalidate can stay stale.
 *
 * Dates do not survive the cache's JSON round trip, and the dashboard calls
 * `getTime()` on them, so they are revived here instead of trusted downstream.
 */
export function cachedListScans(ownerId: string): Promise<ScanRecord[]> {
  return unstable_cache(async () => listScans(ownerId), ["scan-list", ownerId], {
    tags: [scanListTag(ownerId)],
    revalidate: 15,
  })().then(reviveScanDates);
}

/** Drop one owner's cached list. Every write path that touches it calls this. */
function dropScanList(ownerId: string): void {
  revalidateTag(scanListTag(ownerId));
}

/**
 * Completed scans that count against the free allowance. `since` scopes the
 * count to the current day; without it the total is lifetime.
 */
export async function countCompletedScans(
  ownerId: string,
  since?: Date
): Promise<number> {
  return data.scans.countCompleted(ownerId, since);
}

export interface DisputeInput {
  findingId: string;
  reason: string;
  ownerId: string;
}

/**
 * Remove one finding from the owner's report.
 *
 * Ownership is part of the WHERE clause, so a finding belonging to someone
 * else deletes zero rows instead of someone else's report. The scan row and
 * its remaining findings are untouched; only this check goes away.
 */
export async function deleteFinding(input: {
  findingId: string;
  ownerId: string;
}): Promise<boolean> {
  const deleted = await data.findings.deleteOne(input.findingId, input.ownerId);
  if (deleted) dropScanList(input.ownerId);
  return deleted;
}

/**
 * Delete one scan and everything hanging off it.
 *
 * Findings, events and the stored archive all go with the row — they cascade
 * from the scan. A queued or running scan is refused: the worker is still
 * writing events against that id, and removing the row under it turns a live
 * run into a stream of foreign-key failures. Ownership is in the WHERE clause,
 * so someone else's scan deletes zero rows.
 */
export type DeleteScanResult = "deleted" | "running" | "missing";

export async function deleteScan(input: {
  scanId: string;
  ownerId: string;
}): Promise<DeleteScanResult> {
  // Ownership and the terminal-status guard are both inside the mutation, so a
  // scan that started between a read and the delete is never removed mid-run.
  const res = await data.scans.deleteOne(input.scanId, input.ownerId);
  if (!res.ok) return res.reason === "running" ? "running" : "missing";
  // The row took its findings, events and Convex-stored archive with it; an S3
  // object has no foreign key, so it goes here.
  if (res.archiveKey) {
    await deleteArchive(res.archiveKey).catch((err) =>
      console.error("[scans] orphaned archive", res.archiveKey, err)
    );
  }
  dropScanList(input.ownerId);
  return "deleted";
}

/**
 * Remove every finding the owner has, across every scan.
 *
 * Same ownership rule as `deleteFinding`, one level up: `ownerId` is in the
 * WHERE clause, so a caller can only ever clear their own reports. Scans are
 * left in place with empty finding lists — this clears noise from the
 * dashboard, it does not delete the history that produced it.
 */
export async function deleteAllFindings(input: { ownerId: string }): Promise<number> {
  const removed = await data.findings.deleteAllForOwner(input.ownerId);
  if (removed > 0) dropScanList(input.ownerId);
  return removed;
}

/**
 * Records a disagreement with a finding.
 *
 * Ownership is enforced in the WHERE clause, not checked afterwards, so a
 * mismatched owner updates zero rows instead of the wrong report.
 */
export async function disputeFinding(input: DisputeInput): Promise<boolean> {
  // Ownership is checked inside the mutation; a mismatched owner writes nothing.
  const disputed = await data.findings.dispute(
    input.findingId,
    input.ownerId,
    input.reason.slice(0, 500)
  );
  if (disputed) dropScanList(input.ownerId);
  return disputed;
}
