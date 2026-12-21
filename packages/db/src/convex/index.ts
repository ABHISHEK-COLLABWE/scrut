import { ConvexHttpClient } from "convex/browser";
import type { FunctionReference } from "convex/server";
import type { Doc, Id } from "../../../../convex/_generated/dataModel.js";
import { internal } from "../../../../convex/_generated/api.js";

/**
 * The Convex data layer.
 *
 * Every call is an internal Convex function reached with the deployment's admin
 * key — server-to-server only, never from a browser. Nothing here is a public
 * query or mutation, so knowing the deployment URL is not enough to read or
 * write anyone's data.
 *
 * Dates: Convex stores ms-epoch numbers; the app's interfaces still speak Date
 * because the report UI calls `getTime()` on them. Conversion happens here,
 * once, at the seam.
 */

export interface UserRow {
  id: string;
  clerkId: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  name: string | null;
  imageUrl: string | null;
  role: string;
  plan: string;
  planStatus: string;
  planRenewsAt: Date | null;
  planEventAt: Date | null;
  dodoCustomerId: string | null;
  dodoSubscriptionId: string | null;
  accountStatus: string | null;
  billingHold: string | null;
  billingHoldSubscriptionId: string | null;
  billingHoldAt: Date | null;
  billingHoldRef: string | null;
  emailVerifiedAt: Date | null;
  trialStartedAt: Date | null;
  createdAt: Date;
}

export interface ScanRow {
  id: string;
  ownerId: string;
  status: string;
  sourceName: string;
  sourceKind: string;
  archiveKey: string | null;
  archiveStorageId: string | null;
  archiveBytes: number | null;
  riskScore: number | null;
  verdictSummary: string | null;
  stats: unknown;
  error: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ScanJobRow {
  scanId: string;
  ownerId: string;
  status: string;
  attempts: number;
  maxAttempts: number;
  runAfter: Date;
  leaseUntil: Date | null;
  workerId: string | null;
  lastError: string | null;
  createdAt: Date;
  updatedAt: Date;
  finishedAt: Date | null;
}

export interface FindingRow {
  id: string;
  scanId: string;
  severity: string;
  title: string;
  whatIsWrong: string | null;
  whyItMatters: string | null;
  howToFix: string | null;
  attackType: string | null;
  cwe: string | null;
  path: string | null;
  lines: string | null;
  source: string;
  confidence: number | null;
  reasoning: string | null;
  exploitPath: string | null;
  remediation: string | null;
  dedupeKey: string;
  models: string[];
  corroboration: number | null;
  disputed: boolean;
  disputeReason: string | null;
}

export interface EventRow {
  id: string;
  scanId: string;
  ts: Date;
  agent: string;
  level: string;
  message: string;
  meta: unknown;
}

export interface ScanWithChildren {
  scan: ScanRow;
  findings: FindingRow[];
  events: EventRow[];
}

const ms = (n: number | undefined | null): Date | null => (n == null ? null : new Date(n));
const msOrNow = (n: number) => new Date(n);

function toUser(doc: Doc<"users">): UserRow {
  return {
    id: doc.id,
    clerkId: doc.clerkId,
    email: doc.email,
    firstName: doc.firstName ?? null,
    lastName: doc.lastName ?? null,
    name: doc.name ?? null,
    imageUrl: doc.imageUrl ?? null,
    role: doc.role,
    plan: doc.plan,
    planStatus: doc.planStatus,
    planRenewsAt: ms(doc.planRenewsAt),
    planEventAt: ms(doc.planEventAt),
    dodoCustomerId: doc.dodoCustomerId ?? null,
    dodoSubscriptionId: doc.dodoSubscriptionId ?? null,
    accountStatus: doc.accountStatus ?? null,
    billingHold: doc.billingHold ?? null,
    billingHoldSubscriptionId: doc.billingHoldSubscriptionId ?? null,
    billingHoldAt: ms(doc.billingHoldAt),
    billingHoldRef: doc.billingHoldRef ?? null,
    emailVerifiedAt: ms(doc.emailVerifiedAt),
    trialStartedAt: ms(doc.trialStartedAt),
    createdAt: msOrNow(doc.createdAt),
  };
}

export function toScan(doc: Doc<"scans">): ScanRow {
  return {
    id: doc.id,
    ownerId: doc.ownerId,
    status: doc.status,
    sourceName: doc.sourceName,
    sourceKind: doc.sourceKind,
    archiveKey: doc.archiveKey ?? null,
    archiveStorageId: doc.archiveStorageId ?? null,
    archiveBytes: doc.archiveBytes ?? null,
    riskScore: doc.riskScore ?? null,
    verdictSummary: doc.verdictSummary ?? null,
    stats: doc.stats ?? null,
    error: doc.error ?? null,
    startedAt: ms(doc.startedAt),
    finishedAt: ms(doc.finishedAt),
    createdAt: msOrNow(doc.createdAt),
    updatedAt: msOrNow(doc.updatedAt),
  };
}

export function toJob(doc: Omit<Doc<"scan_jobs">, "_creationTime">): ScanJobRow {
  return {
    scanId: doc.scanId,
    ownerId: doc.ownerId,
    status: doc.status,
    attempts: doc.attempts,
    maxAttempts: doc.maxAttempts,
    runAfter: msOrNow(doc.runAfter),
    leaseUntil: ms(doc.leaseUntil),
    workerId: doc.workerId ?? null,
    lastError: doc.lastError ?? null,
    createdAt: msOrNow(doc.createdAt),
    updatedAt: msOrNow(doc.updatedAt),
    finishedAt: ms(doc.finishedAt),
  };
}

export function toFinding(doc: Doc<"findings">): FindingRow {
  return {
    id: doc.id,
    scanId: doc.scanId,
    severity: doc.severity,
    title: doc.title,
    whatIsWrong: doc.whatIsWrong ?? null,
    whyItMatters: doc.whyItMatters ?? null,
    howToFix: doc.howToFix ?? null,
    attackType: doc.attackType ?? null,
    cwe: doc.cwe ?? null,
    path: doc.path ?? null,
    lines: doc.lines ?? null,
    source: doc.source,
    confidence: doc.confidence ?? null,
    reasoning: doc.reasoning ?? null,
    exploitPath: doc.exploitPath ?? null,
    remediation: doc.remediation ?? null,
    dedupeKey: doc.dedupeKey,
    models: doc.models,
    corroboration: doc.corroboration ?? null,
    disputed: doc.disputed,
    disputeReason: doc.disputeReason ?? null,
  };
}

export function toEvent(doc: Doc<"scan_events">): EventRow {
  return {
    id: doc.id,
    scanId: doc.scanId,
    ts: msOrNow(doc.ts),
    agent: doc.agent,
    level: doc.level,
    message: doc.message,
    meta: doc.meta ?? null,
  };
}

function adminClient(): ConvexHttpClient {
  const url = process.env.CONVEX_URL ?? process.env.NEXT_PUBLIC_CONVEX_URL;
  const key = process.env.CONVEX_ADMIN_KEY;
  if (!url) {
    throw new Error("CONVEX_URL is not set — cannot reach the Convex backend.");
  }
  if (!key) {
    throw new Error("CONVEX_ADMIN_KEY is not set — server-side Convex calls require it.");
  }
  const client = new ConvexHttpClient(url);
  // setAdminAuth is runtime-public but @internal in the 1.49 typings.
  (client as unknown as { setAdminAuth(token: string): void }).setAdminAuth(key);
  return client;
}

const globalForConvex = globalThis as unknown as { convex?: ConvexHttpClient };

function db(): ConvexHttpClient {
  if (!globalForConvex.convex) globalForConvex.convex = adminClient();
  return globalForConvex.convex;
}

type InternalQuery = FunctionReference<"query", "internal", any, any>;
type InternalMutation = FunctionReference<"mutation", "internal", any, any>;

/**
 * ConvexHttpClient's typings accept public references only. Every function the
 * app calls is internal — the same wire call, authorized by the deploy key
 * instead of a browser session — so the visibility is erased here, once.
 */
function q<F extends InternalQuery>(fn: F, args: F["_args"]): Promise<F["_returnType"]> {
  return db().query(fn as unknown as FunctionReference<"query">, args) as Promise<
    F["_returnType"]
  >;
}

function m<F extends InternalMutation>(
  fn: F,
  args: F["_args"],
  options?: { skipQueue?: boolean }
): Promise<F["_returnType"]> {
  return db().mutation(
    fn as unknown as FunctionReference<"mutation">,
    args,
    options as never
  ) as Promise<F["_returnType"]>;
}

/** One-shot upload to Convex storage; returns the storage id. */
async function put(bytes: Uint8Array, contentType = "application/zip"): Promise<string> {
  const url = await m(internal.functions.chunks.uploadUrl, {});
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": contentType },
    body: new Blob([bytes as unknown as ArrayBuffer], { type: contentType }),
  });
  if (!res.ok) throw new Error(`Convex storage upload failed (${res.status})`);
  const json = (await res.json()) as { storageId?: string };
  if (!json.storageId) throw new Error("Convex storage returned no storageId");
  return json.storageId;
}

export interface ScanCreateInput {
  ownerId: string;
  sourceName: string;
  sourceKind: string;
  status?: string;
  archiveKey?: string | null;
  archiveStorageId?: string | null;
  archiveBytes?: number | null;
}

function scanCreateArgs(input: ScanCreateInput) {
  return {
    ownerId: input.ownerId,
    sourceName: input.sourceName,
    sourceKind: input.sourceKind,
    status: input.status ?? "queued",
    archiveKey: input.archiveKey ?? undefined,
    archiveStorageId: (input.archiveStorageId ?? undefined) as
      | Id<"_storage">
      | undefined,
    archiveBytes: input.archiveBytes ?? undefined,
  };
}

/** What the create mutation inserted — no worker has touched the row yet. */
function createdScanRow(id: string, input: ScanCreateInput): ScanRow {
  const now = new Date();
  return {
    id,
    ownerId: input.ownerId,
    status: input.status ?? "queued",
    sourceName: input.sourceName,
    sourceKind: input.sourceKind,
    archiveKey: input.archiveKey ?? null,
    archiveStorageId: input.archiveStorageId ?? null,
    archiveBytes: input.archiveBytes ?? null,
    riskScore: null,
    verdictSummary: null,
    stats: null,
    error: null,
    startedAt: null,
    finishedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

export const data = {
  users: {
    async getByClerk(clerkId: string): Promise<UserRow | null> {
      const doc = await q(internal.functions.users.getByClerk, { clerkId });
      return doc ? toUser(doc) : null;
    },
    async getByCustomer(customerId: string): Promise<UserRow | null> {
      const doc = await q(internal.functions.users.getByCustomer, { customerId });
      return doc ? toUser(doc) : null;
    },
    async getBySubscription(subscriptionId: string): Promise<UserRow | null> {
      const doc = await q(internal.functions.users.getBySubscription, {
        subscriptionId,
      });
      return doc ? toUser(doc) : null;
    },
    async ensure(input: {
      clerkId: string;
      email: string;
      firstName?: string | null;
      lastName?: string | null;
      name?: string | null;
      imageUrl?: string | null;
      emailVerifiedAt?: Date | null;
    }): Promise<string> {
      return m(internal.functions.users.ensureUser, {
        clerkId: input.clerkId,
        email: input.email,
        firstName: input.firstName ?? undefined,
        lastName: input.lastName ?? undefined,
        name: input.name ?? undefined,
        imageUrl: input.imageUrl ?? undefined,
        emailVerifiedAt: input.emailVerifiedAt?.getTime(),
      });
    },
    async claimCustomer(
      clerkId: string,
      customerId: string
    ): Promise<{ linked: string | null; conflict: boolean }> {
      const res = await m(internal.functions.users.claimCustomer, {
        clerkId,
        customerId,
      });
      return { linked: res.linked, conflict: res.conflict };
    },
    async clearCustomer(clerkId: string, customerId: string): Promise<boolean> {
      const res = await m(internal.functions.users.clearCustomer, {
        clerkId,
        customerId,
      });
      return res.cleared;
    },
    async applyPlan(input: {
      clerkId: string;
      plan: string;
      planStatus: string;
      planRenewsAt?: Date | null;
      planEventAt?: Date | null;
      dodoCustomerId?: string | null;
      dodoSubscriptionId?: string | null;
      eventId?: string | null;
      eventType?: string | null;
    }): Promise<"applied" | "stale" | "missing" | "duplicate" | "conflict"> {
      return m(internal.functions.users.applyPlan, {
        clerkId: input.clerkId,
        plan: input.plan,
        planStatus: input.planStatus,
        planRenewsAt: input.planRenewsAt?.getTime(),
        planEventAt: input.planEventAt?.getTime(),
        dodoCustomerId: input.dodoCustomerId ?? undefined,
        dodoSubscriptionId: input.dodoSubscriptionId ?? undefined,
        eventId: input.eventId ?? undefined,
        eventType: input.eventType ?? undefined,
      });
    },
  },

  /**
   * Billing event ledger and entitlement holds (refunds, disputes). Separate
   * from `users` because these never rewrite the plan snapshot — `applyPlan`
   * stays the only plan writer, and these mutations dedupe by the same
   * webhook-id key in the same ledger.
   */
  billing: {
    async recordEvent(input: {
      eventId: string;
      eventType: string;
      eventAt?: Date | null;
      outcome: string;
      ownerClerkId?: string | null;
      customerId?: string | null;
      subscriptionId?: string | null;
      paymentId?: string | null;
      refundId?: string | null;
      disputeId?: string | null;
      amount?: number | null;
      currency?: string | null;
    }): Promise<"recorded" | "duplicate"> {
      return m(internal.functions.billing.recordEvent, {
        eventId: input.eventId,
        eventType: input.eventType,
        eventAt: input.eventAt?.getTime(),
        outcome: input.outcome,
        ownerClerkId: input.ownerClerkId ?? undefined,
        customerId: input.customerId ?? undefined,
        subscriptionId: input.subscriptionId ?? undefined,
        paymentId: input.paymentId ?? undefined,
        refundId: input.refundId ?? undefined,
        disputeId: input.disputeId ?? undefined,
        amount: input.amount ?? undefined,
        currency: input.currency ?? undefined,
      });
    },
    async applyHold(input: {
      eventId: string;
      eventType: string;
      eventAt?: Date | null;
      clerkId: string;
      kind: "refund" | "dispute";
      action: "hold" | "release";
      holdRef: string;
      subscriptionId?: string | null;
      customerId?: string | null;
      paymentId?: string | null;
      refundId?: string | null;
      disputeId?: string | null;
      amount?: number | null;
      currency?: string | null;
    }): Promise<"applied" | "duplicate" | "missing" | "stale"> {
      return m(internal.functions.billing.applyBillingHold, {
        eventId: input.eventId,
        eventType: input.eventType,
        eventAt: input.eventAt?.getTime(),
        clerkId: input.clerkId,
        kind: input.kind,
        action: input.action,
        holdRef: input.holdRef,
        subscriptionId: input.subscriptionId ?? undefined,
        customerId: input.customerId ?? undefined,
        paymentId: input.paymentId ?? undefined,
        refundId: input.refundId ?? undefined,
        disputeId: input.disputeId ?? undefined,
        amount: input.amount ?? undefined,
        currency: input.currency ?? undefined,
      });
    },
  },

  scans: {
    async create(input: ScanCreateInput): Promise<ScanRow> {
      const res = await m(internal.functions.scans.create, scanCreateArgs(input));
      return createdScanRow(res.id, input);
    },
    /**
     * Create a scan only if the owner's window (month) still has room.
     *
     * Refusal comes from the same serializable mutation that inserts, so N
     * parallel starts cannot all pass the count. `used` is the pre-insert
     * count the mutation saw.
     */
    async createGated(
      input: ScanCreateInput,
      gate: {
        since: Date;
        windowLimit: number;
        activeLimit?: number;
      }
    ): Promise<
      | { ok: true; scan: ScanRow }
      | { ok: false; used: number; reason: "active" | "free_limit" }
    > {
      const res = await m(internal.functions.scans.createGated, {
        ...scanCreateArgs(input),
        since: gate.since.getTime(),
        // The wire name predates the monthly window. Convex deploys separately
        // from the web app, so sending the legacy name keeps this build working
        // against a Convex deployment that has not taken the rename yet; the
        // function accepts both and prefers `windowLimit` from newer callers.
        dailyLimit: gate.windowLimit,
        activeLimit: gate.activeLimit,
      });
      if (!res.ok) return { ok: false, used: res.used, reason: res.reason };
      return { ok: true, scan: createdScanRow(res.id, input) };
    },
    async get(id: string): Promise<ScanRow | null> {
      const doc = await q(internal.functions.scans.get, { id });
      return doc ? toScan(doc) : null;
    },
    async getWithFindings(id: string): Promise<ScanWithChildren | null> {
      const res = await q(internal.functions.scans.getWithFindings, { id });
      if (!res) return null;
      // No transcript: the report's SSE stream owns those rows.
      return {
        scan: toScan(res.scan),
        findings: res.findings.map(toFinding),
        events: [],
      };
    },
    async list(ownerId: string, limit = 100): Promise<ScanRow[]> {
      const rows = await q(internal.functions.scans.listByOwner, {
        ownerId,
        limit,
      });
      return rows.map(toScan);
    },
    async listWithChildren(ownerId: string, limit = 100): Promise<ScanWithChildren[]> {
      const rows = await q(internal.functions.scans.listByOwnerWithChildren, {
        ownerId,
        limit,
      });
      // The list query carries no transcripts; only the single-scan read does.
      return rows.map(
        (r: { scan: Doc<"scans">; findings: Doc<"findings">[] }) => ({
          scan: toScan(r.scan),
          findings: r.findings.map(toFinding),
          events: [],
        })
      );
    },
    async countCompleted(ownerId: string, since?: Date): Promise<number> {
      return q(internal.functions.scans.countCompleted, {
        ownerId,
        since: since?.getTime(),
      });
    },
    async findUploading(ownerId: string): Promise<ScanRow | null> {
      const doc = await q(internal.functions.scans.findUploadingByOwner, {
        ownerId,
      });
      return doc ? toScan(doc) : null;
    },
    /** Terminal rows still holding an S3 key — the archive sweep's work list. */
    async listArchiveKeys(
      limit = 100
    ): Promise<Array<{ id: string; archiveKey: string }>> {
      return q(internal.functions.scans.listArchiveKeys, { limit });
    },
    /** Download URL for the scan's stored archive; null when it has none. */
    async archiveUrl(id: string): Promise<string | null> {
      return q(internal.functions.scans.archiveUrl, { id });
    },
    /** Delete the stored archive (blob and pointers) after a terminal run. */
    async clearArchive(id: string): Promise<boolean> {
      return m(internal.functions.scans.clearArchive, { id });
    },
    async updateStatus(
      id: string,
      patch: {
        status?: string;
        error?: string | null;
        riskScore?: number | null;
        verdictSummary?: string | null;
        stats?: Record<string, unknown>;
        startedAt?: Date | null;
        finishedAt?: Date | null;
        archiveKey?: string | null;
        archiveStorageId?: string | null;
        archiveBytes?: number;
      }
    ): Promise<boolean> {
      return m(internal.functions.scans.updateStatus, {
        id,
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.error !== undefined ? { error: patch.error } : {}),
        ...(patch.riskScore !== undefined ? { riskScore: patch.riskScore } : {}),
        ...(patch.verdictSummary !== undefined
          ? { verdictSummary: patch.verdictSummary }
          : {}),
        ...(patch.stats !== undefined ? { stats: patch.stats } : {}),
        ...(patch.startedAt !== undefined ? { startedAt: patch.startedAt?.getTime() ?? null } : {}),
        ...(patch.finishedAt !== undefined
          ? { finishedAt: patch.finishedAt?.getTime() ?? null }
          : {}),
        ...(patch.archiveKey !== undefined ? { archiveKey: patch.archiveKey } : {}),
        ...(patch.archiveStorageId !== undefined
          ? { archiveStorageId: (patch.archiveStorageId as Id<"_storage"> | null) }
          : {}),
        ...(patch.archiveBytes !== undefined ? { archiveBytes: patch.archiveBytes } : {}),
      });
    },
    async deleteTerminal(ids: string[], ownerId: string): Promise<string[]> {
      if (!ids.length) return [];
      return m(internal.functions.scans.deleteTerminal, { ids, ownerId });
    },
    async deleteOne(
      id: string,
      ownerId?: string
    ): Promise<{ ok: boolean; reason: string; archiveKey?: string | null }> {
      return m(internal.functions.scans.deleteOne, { id, ownerId });
    },
  },

  jobs: {
    async claimNext(workerId: string, leaseMs: number) {
      return m(internal.functions.jobs.claimNext, { workerId, leaseMs });
    },
    async claimScan(scanId: string, workerId: string, leaseMs: number) {
      return m(internal.functions.jobs.claimScan, { scanId, workerId, leaseMs });
    },
    async heartbeat(scanId: string, workerId: string, leaseMs: number): Promise<boolean> {
      return m(internal.functions.jobs.heartbeat, { scanId, workerId, leaseMs });
    },
    async complete(scanId: string, workerId: string): Promise<boolean> {
      return m(internal.functions.jobs.complete, { scanId, workerId });
    },
    async retry(
      scanId: string,
      workerId: string,
      error: string,
      delayMs: number
    ): Promise<{ retried: boolean; attempts: number }> {
      return m(internal.functions.jobs.retry, { scanId, workerId, error, delayMs });
    },
    async fail(scanId: string, workerId: string, error: string): Promise<boolean> {
      return m(internal.functions.jobs.fail, { scanId, workerId, error });
    },
    async get(scanId: string): Promise<ScanJobRow | null> {
      const doc = await q(internal.functions.jobs.get, { scanId });
      return doc ? toJob(doc) : null;
    },
    async requeueExpired(limit = 50) {
      return m(internal.functions.jobs.requeueExpired, { limit });
    },
    async depth(limit = 500): Promise<number> {
      return q(internal.functions.jobs.depth, { limit });
    },
    async stats(limit = 500): Promise<{
      queued: number;
      oldestQueuedAt: number | null;
      running: number;
    }> {
      return q(internal.functions.jobs.stats, { limit });
    },
  },
  chunks: {
    put,
    async discard(storageId: string): Promise<void> {
      await m(internal.functions.chunks.discard, {
        storageId: storageId as Id<"_storage">,
      });
    },
    async uploadUrl(): Promise<string> {
      return m(internal.functions.chunks.uploadUrl, {});
    },
    async claim(input: {
      scanId: string;
      seq: number;
      storageId: string;
      size: number;
    }): Promise<"landed" | "duplicate" | "rejected"> {
      const res = await m(internal.functions.chunks.claim, {
        scanId: input.scanId,
        seq: input.seq,
        storageId: input.storageId as Id<"_storage">,
        size: input.size,
      });
      return res.status;
    },
    async add(input: {
      scanId: string;
      seq: number;
      storageId: string;
      size: number;
    }): Promise<"landed" | "duplicate" | "rejected"> {
      // Queued, deliberately: the mutation heartbeats the SCAN row on every
      // slice, and three slices travel at once. `skipQueue` would run them
      // concurrently against the same row and Convex answers that with a
      // ConcurrentApiConflict throw — a 500 on a slice is a 3.5 MB re-upload.
      // One indexed insert plus one patch is microseconds; the transfer above it
      // is the only thing worth parallelising.
      const res = await m(internal.functions.chunks.add, {
        scanId: input.scanId,
        seq: input.seq,
        storageId: input.storageId as Id<"_storage">,
        size: input.size,
      });
      return res.status;
    },
    async list(scanId: string) {
      return q(internal.functions.chunks.list, { scanId });
    },
    async listWithUrls(scanId: string) {
      return q(internal.functions.chunks.listWithUrls, { scanId });
    },
    async finalize(scanId: string, archiveBytes: number) {
      return m(internal.functions.chunks.finalize, { scanId, archiveBytes });
    },
    async removeByScan(scanId: string): Promise<number> {
      return m(internal.functions.chunks.removeByScan, { scanId });
    },
  },

  findings: {
    async replaceAll(
      scanId: string,
      findings: Array<{
        severity: string;
        title: string;
        whatIsWrong?: string | null;
        whyItMatters?: string | null;
        howToFix?: string | null;
        attackType?: string | null;
        cwe?: string | null;
        path?: string | null;
        lines?: string | null;
        source: string;
        confidence?: number | null;
        reasoning?: string | null;
        exploitPath?: string | null;
        remediation?: string | null;
        dedupeKey: string;
        models: string[];
        corroboration?: number | null;
      }>
    ): Promise<number> {
      return m(internal.functions.findings.replaceAll, {
        scanId,
        findings: findings.map((f) => ({
          severity: f.severity,
          title: f.title,
          whatIsWrong: f.whatIsWrong ?? undefined,
          whyItMatters: f.whyItMatters ?? undefined,
          howToFix: f.howToFix ?? undefined,
          attackType: f.attackType ?? undefined,
          cwe: f.cwe ?? undefined,
          path: f.path ?? undefined,
          lines: f.lines ?? undefined,
          source: f.source,
          confidence: f.confidence ?? undefined,
          reasoning: f.reasoning ?? undefined,
          exploitPath: f.exploitPath ?? undefined,
          remediation: f.remediation ?? undefined,
          dedupeKey: f.dedupeKey,
          models: f.models,
          corroboration: f.corroboration ?? undefined,
        })),
      });
    },
    async get(id: string): Promise<FindingRow | null> {
      const doc = await q(internal.functions.findings.getById, { id });
      return doc ? toFinding(doc) : null;
    },
    async deleteOne(findingId: string, ownerId: string): Promise<boolean> {
      return m(internal.functions.findings.deleteOne, { findingId, ownerId });
    },
    async deleteAllForOwner(ownerId: string): Promise<number> {
      return m(internal.functions.findings.deleteAllForOwner, { ownerId });
    },
    async dispute(findingId: string, ownerId: string, reason: string): Promise<boolean> {
      return m(internal.functions.findings.dispute, {
        findingId,
        ownerId,
        reason,
      });
    },
  },

  events: {
    async emit(
      scanId: string,
      agent: string,
      level: string,
      message: string,
      meta?: Record<string, unknown>
    ): Promise<boolean> {
      return m(internal.functions.events.emit, {
        scanId,
        agent,
        level,
        message,
        meta,
      });
    },
    async listByScan(scanId: string): Promise<EventRow[]> {
      const rows = await q(internal.functions.events.listByScan, { scanId });
      return rows.map(toEvent);
    },
    async listAfter(scanId: string, after: Date): Promise<EventRow[]> {
      const rows = await q(internal.functions.events.listAfter, {
        scanId,
        afterTs: after.getTime(),
      });
      return rows.map(toEvent);
    },
  },

  waitlist: {
    async upsert(email: string, source: string) {
      return m(internal.functions.waitlist.upsert, { email, source });
    },
    async count(): Promise<number> {
      return q(internal.functions.waitlist.countAll, {});
    },
  },

  /**
   * First-party funnel events. `record` is best-effort at the call site: a
   * failed event must never fail the paid action it describes.
   */
  funnel: {
    async record(input: {
      name: string;
      ownerId?: string | null;
      props?: Record<string, unknown>;
    }): Promise<void> {
      await m(internal.functions.funnel.record, {
        name: input.name,
        ownerId: input.ownerId ?? undefined,
        props: input.props,
      });
    },
    async counts(since: Date): Promise<{
      total: number;
      counts: Record<string, number>;
      truncated: boolean;
    }> {
      return q(internal.functions.funnel.counts, { since: since.getTime() });
    },
  },

  /**
   * CI tokens. The digest is the lookup key; the raw token exists only in the
   * response that created it and in the customer's secret store.
   */
  tokens: {
    async create(input: {
      ownerId: string;
      name: string;
      prefix: string;
      tokenHash: string;
    }): Promise<{ id: string }> {
      return m(internal.functions.tokens.create, input);
    },
    async findByHash(tokenHash: string): Promise<{
      id: string;
      ownerId: string;
      name: string;
      prefix: string;
      createdAt: number;
      revokedAt: number | null;
    } | null> {
      const row = await q(internal.functions.tokens.findByHash, { tokenHash });
      if (!row) return null;
      return {
        id: row.id,
        ownerId: row.ownerId,
        name: row.name,
        prefix: row.prefix,
        createdAt: row.createdAt,
        revokedAt: row.revokedAt ?? null,
      };
    },
    async listByOwner(ownerId: string): Promise<
      Array<{
        id: string;
        name: string;
        prefix: string;
        createdAt: number;
        revokedAt: number | null;
      }>
    > {
      const rows = await q(internal.functions.tokens.listByOwner, { ownerId });
      return rows.map((row) => ({
        id: row.id,
        name: row.name,
        prefix: row.prefix,
        createdAt: row.createdAt,
        revokedAt: row.revokedAt ?? null,
      }));
    },
    async countActive(ownerId: string): Promise<number> {
      return q(internal.functions.tokens.countActive, { ownerId });
    },
    async revoke(id: string, ownerId: string): Promise<boolean> {
      return m(internal.functions.tokens.revoke, { id, ownerId });
    },
    async touch(id: string): Promise<void> {
      await m(internal.functions.tokens.touch, { id });
    },
  },

  health: {
    async ping() {
      return q(internal.functions.health.ping, {});
    },
  },
};

export type DataLayer = typeof data;
