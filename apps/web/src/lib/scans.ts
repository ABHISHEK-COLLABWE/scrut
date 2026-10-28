import { prisma, type Finding, type Scan, type ScanEvent } from "@vibesec/db";
import { enrichFinding, type Finding as CoreFinding, type Severity, type Source } from "@vibesec/core";

/**
 * Prisma-backed scan store — the replacement for the in-memory mock store.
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

function toFinding(f: Finding): FindingRecord {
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

function toEvent(e: ScanEvent): EventRecord {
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

function toScan(scan: Scan & { findings: Finding[]; events: ScanEvent[] }): ScanRecord {
  return {
    id: scan.id,
    ownerId: scan.ownerId,
    status: scan.status,
    sourceName: scan.sourceName,
    sourceKind: scan.sourceKind,
    riskScore: scan.riskScore,
    verdictSummary: scan.verdictSummary,
    error: scan.error,
    createdAt: scan.createdAt,
    startedAt: scan.startedAt,
    finishedAt: scan.finishedAt,
    stats: scan.stats,
    findings: scan.findings.map(toFinding),
    events: scan.events.map(toEvent),
  };
}

/** One project, one current run: a re-upload of the same project replaces the
    earlier runs instead of stacking a second card with the same name.

    "Same project" is the source name, lightly normalized — browsers append
    " (1)" when a file is saved twice and the copy and its original are one
    project; "secura-live" and "secura-live2" are two projects. Only terminal
    runs (done / failed) are removable, so a sweep never severs a worker still
    writing into a live run, and only runs older than the keeper die, so an
    interleaved pair of live runs can never delete the newer one. */
export function normalizeProjectName(name: string): string {
  return name.trim().toLowerCase().replace(/\s*\(\d+\)$/, "").trim();
}

/** Deletes the owner's terminal runs of this project older than `keep` —
    the runs the keeper supersedes. Findings and events cascade off the row. */
export async function purgeSupersededRuns(keep: {
  id: string;
  ownerId: string;
  sourceName: string;
  createdAt: Date;
}): Promise<number> {
  const target = normalizeProjectName(keep.sourceName);
  const rows = await prisma.scan.findMany({
    where: { ownerId: keep.ownerId, status: { in: ["done", "failed"] } },
    select: { id: true, sourceName: true, createdAt: true },
  });
  const ids = rows
    .filter(
      (r) =>
        r.id !== keep.id &&
        r.createdAt < keep.createdAt &&
        normalizeProjectName(r.sourceName) === target
    )
    .map((r) => r.id);
  if (ids.length === 0) return 0;
  return prisma.scan.deleteMany({ where: { id: { in: ids }, ownerId: keep.ownerId } }).then((r) => r.count);
}

export interface CreateScanInput {
  ownerId: string;
  sourceName: string;
  sourceKind: "zip" | "folder" | "url";
  archive: Uint8Array;
}

export async function createScan(input: CreateScanInput): Promise<ScanRecord> {
  const scan = await prisma.scan.create({
    data: {
      ownerId: input.ownerId,
      sourceName: input.sourceName,
      sourceKind: input.sourceKind,
      status: "queued",
      archive: Buffer.from(input.archive),
      archiveBytes: input.archive.byteLength,
    },
    include: { findings: true, events: true },
  });
  // The new row IS the project's current scan. Earlier terminal runs of the
  // same project are stacked duplicates of it — gone now, while the upload is
  // still the thing the visitor is waiting on.
  await purgeSupersededRuns({
    id: scan.id,
    ownerId: scan.ownerId,
    sourceName: scan.sourceName,
    createdAt: scan.createdAt,
  }).catch((err) => console.error("[scans] supersede sweep failed:", err));
  return toScan(scan);
}

/**
 * One scan with its findings and events.
 *
 * Callers must still check ownership before rendering: this is an unscoped
 * lookup, and scan ids are guessable.
 */
export async function getScan(id: string): Promise<ScanRecord | null> {
  const scan = await prisma.scan.findUnique({
    where: { id },
    include: {
      findings: true,
      events: { orderBy: { ts: "asc" } },
    },
  });
  return scan ? toScan(scan) : null;
}

/** Newest first. The archive blob is never selected here — it is megabytes. */
export async function listScans(ownerId: string): Promise<ScanRecord[]> {
  const scans = await prisma.scan.findMany({
    where: { ownerId },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: {
      findings: true,
      events: { orderBy: { ts: "asc" } },
    },
  });
  return scans.map(toScan);
}

/**
 * Completed scans that count against the free allowance. `since` scopes the
 * count to the current day; without it the total is lifetime.
 */
export async function countCompletedScans(
  ownerId: string,
  since?: Date
): Promise<number> {
  return prisma.scan.count({
    where: {
      ownerId,
      status: "done",
      ...(since ? { createdAt: { gte: since } } : {}),
    },
  });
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
  const { count } = await prisma.finding.deleteMany({
    where: { id: input.findingId, scan: { ownerId: input.ownerId } },
  });
  return count > 0;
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
  const scan = await prisma.scan.findFirst({
    where: { id: input.scanId, ownerId: input.ownerId },
    select: { status: true },
  });
  if (!scan) return "missing";
  if (scan.status === "queued" || scan.status === "running") return "running";

  // The status is repeated in the delete so a scan that started in between the
  // read and the write is not removed mid-run.
  const { count } = await prisma.scan.deleteMany({
    where: {
      id: input.scanId,
      ownerId: input.ownerId,
      status: { in: ["done", "failed"] },
    },
  });
  return count > 0 ? "deleted" : "missing";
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
  const { count } = await prisma.finding.deleteMany({
    where: { scan: { ownerId: input.ownerId } },
  });
  return count;
}

/**
 * Records a disagreement with a finding.
 *
 * Ownership is enforced in the WHERE clause, not checked afterwards, so a
 * mismatched owner updates zero rows instead of the wrong report.
 */
export async function disputeFinding(input: DisputeInput): Promise<boolean> {
  const finding = await prisma.finding.findUnique({
    where: { id: input.findingId },
    include: { scan: { select: { ownerId: true } } },
  });
  if (!finding || finding.scan.ownerId !== input.ownerId) return false;

  await prisma.finding.update({
    where: { id: input.findingId },
    data: { disputed: true, disputeReason: input.reason.slice(0, 500) },
  });
  return true;
}
