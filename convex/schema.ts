import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

/**
 * Convex schema for the app's six tables (ported from the retired Postgres
 * schema; the Prisma file and its Supabase hardening script are gone).
 * `workspaces` was retired with the port — it had zero consumers.
 *
 * Port decisions (see docs/superpowers/plans/2026-10-31-convex-backend-migration.md):
 * - No unique constraints exist in Convex: every "unique" below
 *   (clerkId/email, (scanId, seq), (scanId, dedupeKey), dodoCustomerId,
 *   waitlist email) is enforced as index-lookup → .unique() → conditional
 *   write INSIDE one serializable mutation.
 * - Bytes >1MiB cannot be document fields: chunk payloads live in `_storage`,
 *   referenced by chunk metadata documents.
 * - Timestamps are ms-epoch numbers (they were DateTime in Postgres).
 * - cuid string ids are kept as `id` fields for URL/log continuity; Convex
 *   `_id`/`_creationTime` are system-managed.
 */
export default defineSchema({
  users: defineTable({
    id: v.string(), // legacy cuid PK (kept for continuity)
    clerkId: v.string(), // ownership key; mirrors Clerk user id
    email: v.string(),
    firstName: v.optional(v.string()),
    lastName: v.optional(v.string()),
    name: v.optional(v.string()),
    imageUrl: v.optional(v.string()),
    role: v.string(), // "user" (no other roles in product today)
    plan: v.string(), // "free" | "beta" | "pro"
    planStatus: v.string(), // inactive|active|past_due|cancelled
    planRenewsAt: v.optional(v.number()), // ms epoch
    planEventAt: v.optional(v.number()), // ms epoch; webhook out-of-order guard
    dodoCustomerId: v.optional(v.string()),
    dodoSubscriptionId: v.optional(v.string()),
    // Account-level eligibility. Absent = active; set server-side by ops.
    accountStatus: v.optional(v.string()), // active | suspended | disabled
    // Refund/dispute entitlement hold, scoped to the subscription it concerns.
    billingHold: v.optional(v.string()), // refund | dispute
    billingHoldSubscriptionId: v.optional(v.string()),
    billingHoldAt: v.optional(v.number()),
    billingHoldRef: v.optional(v.string()), // refund_id | dispute_id
    emailVerifiedAt: v.optional(v.number()),
    // ms epoch; the 7-day free trial starts on the first signed-in touch.
    trialStartedAt: v.optional(v.number()),
    createdAt: v.number(),
  })
    .index("by_clerk", ["clerkId"])
    .index("by_email", ["email"])
    .index("by_dodo_customer", ["dodoCustomerId"])
    .index("by_dodo_subscription", ["dodoSubscriptionId"]),

  scans: defineTable({
    id: v.string(), // legacy cuid PK (URL surfaces /scan/{id})
    ownerId: v.string(), // User.clerkId
    status: v.string(), // uploading | queued | running | done | failed
    sourceName: v.string(),
    sourceKind: v.string(), // zip | folder | url | file
    archiveKey: v.optional(v.string()), // S3 object key (single-up path)
    archiveStorageId: v.optional(v.id("_storage")), // Convex-side blob
    archiveBytes: v.optional(v.number()),
    riskScore: v.optional(v.number()),
    verdictSummary: v.optional(v.string()),
    stats: v.optional(v.record(v.string(), v.any())),
    error: v.optional(v.string()),
    startedAt: v.optional(v.number()),
    finishedAt: v.optional(v.number()),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_owner_created", ["ownerId", "createdAt"])
    .index("by_status", ["status", "createdAt"])
    // Reaper + health census: stale rows in one status without loading the
    // whole status first (status is the prefix, updatedAt is the range).
    .index("by_status_updated", ["status", "updatedAt"])
    // Free-scan window and in-flight lookup: done/uploading rows for one owner.
    .index("by_owner_status_created", ["ownerId", "status", "createdAt"])
    .index("by_owner_source", ["ownerId", "sourceName"])
    // Archive sweep: terminal rows still pointing at an S3 object. Documents
    // without the field are absent from this index, so a key range matches
    // only rows that actually still have bytes to collect.
    .index("by_status_archive", ["status", "archiveKey"])
    .index("by_legacy_id", ["id"]),

  /**
   * Durable work queue for scans.
   *
   * A scan row is the user-visible state; this row is the worker's state. They
   * are deliberately separate: retries, lease expiry and dead-lettering must
   * not erase what the report page already knows. `scanId` is the public string
   * id, so every worker path can use the same `by_legacy_id` lookup as the app.
   *
   * `status` is queued | running | done | failed. `attempts` increments at
   * claim time, not at completion, so a worker that dies during a scan still
   * spends an attempt. `runAfter` is the backoff clock; `leaseUntil` is the
   * crash detector. Both are indexed because the reaper and claim loop must
   * never table-scan while the queue is hot.
   */
  scan_jobs: defineTable({
    scanId: v.string(),
    ownerId: v.string(),
    status: v.string(), // queued | running | done | failed
    attempts: v.number(),
    maxAttempts: v.number(),
    runAfter: v.number(),
    leaseUntil: v.optional(v.number()),
    workerId: v.optional(v.string()),
    lastError: v.optional(v.string()),
    createdAt: v.number(),
    updatedAt: v.number(),
    finishedAt: v.optional(v.number()),
  })
    .index("by_scan", ["scanId"])
    .index("by_status_runAfter", ["status", "runAfter"])
    .index("by_status_lease", ["status", "leaseUntil"]),

  scan_chunks: defineTable({
    id: v.string(), // legacy cuid PK — NOT the slice key (see scanId+seq pin)
    scanId: v.string(), // Scan.id
    seq: v.number(), // slice position; contiguity checked at finalize
    storageId: v.id("_storage"), // payload lives in _storage (>1MiB field limit)
    size: v.number(),
    createdAt: v.number(),
  }).index("by_scan_seq", ["scanId", "seq"]), // idempotency + ordered finalize

  findings: defineTable({
    id: v.string(),
    scanId: v.string(),
    severity: v.string(), // critical|high|medium|low|info
    title: v.string(),
    whatIsWrong: v.optional(v.string()),
    whyItMatters: v.optional(v.string()),
    howToFix: v.optional(v.string()),
    attackType: v.optional(v.string()),
    cwe: v.optional(v.string()),
    path: v.optional(v.string()),
    lines: v.optional(v.string()),
    source: v.string(), // secrets|sast|deps|analyst
    confidence: v.optional(v.number()),
    reasoning: v.optional(v.string()),
    exploitPath: v.optional(v.string()),
    remediation: v.optional(v.string()),
    models: v.array(v.string()), // panel consensus models
    corroboration: v.optional(v.number()), // null = panel never ran
    disputed: v.boolean(),
    disputeReason: v.optional(v.string()),
    dedupeKey: v.string(),
  })
    .index("by_scan_severity", ["scanId", "severity"])
    .index("by_scan_dedupe", ["scanId", "dedupeKey"]) // replace-in-one-tx
    .index("by_legacy_id", ["id"]),

  scan_events: defineTable({
    id: v.string(),
    scanId: v.string(),
    ts: v.number(), // ms epoch; SSE-era `ts > lastTs` pointer becomes reactive
    agent: v.string(), // SYSTEM|SCANNER|RT-01|BT-02|JUDGE|PRESENCE
    level: v.string(), // info|warn|error
    message: v.string(),
    meta: v.optional(v.record(v.string(), v.any())), // graph transport kinds
  })
    .index("by_scan_ts", ["scanId", "ts"])
    // Retention: age-ordered scan across all scans, so pruning never has to
    // read the whole event table.
    .index("by_ts", ["ts"]),

  waitlist_entries: defineTable({
    id: v.string(),
    email: v.string(), // effectively unique: CAS via by_email in one tx
    source: v.string(), // "paywall"
    createdAt: v.number(),
  }).index("by_email", ["email"]),

  /**
   * First-party funnel events (see convex/functions/funnel.ts). Append-only,
   * no PII: name, optional owner id, tiny props, timestamp. The monthly report
   * reads one created-at range instead of scanning the table.
   */
  funnel_events: defineTable({
    id: v.string(),
    name: v.string(),
    ownerId: v.optional(v.string()),
    props: v.optional(v.record(v.string(), v.any())),
    createdAt: v.number(),
  }).index("by_created", ["createdAt"]),

  /**
   * Durable billing webhook ledger / replay guard.
   *
   * `eventId` is the Standard Webhooks `webhook-id` header. Every processed
   * delivery is recorded here — including stale, unmatched and ignored ones —
   * so a redelivery is a recognized duplicate instead of a second state
   * transition. Entitlement writes insert this row in the same serializable
   * mutation as the plan/hold patch, so a crash can never lose the dedupe
   * marker while keeping the entitlement change (or vice versa). No card data
   * or email is stored: only provider object ids, type, amount/currency and
   * processing outcome for audit.
   */
  billing_webhook_events: defineTable({
    eventId: v.string(), // webhook-id header (or derived fallback)
    eventType: v.string(),
    providerEventAt: v.optional(v.number()),
    receivedAt: v.number(),
    outcome: v.string(), // applied | stale | duplicate | conflict | unmatched | hold_applied | hold_released | ...
    ownerClerkId: v.optional(v.string()),
    customerId: v.optional(v.string()),
    subscriptionId: v.optional(v.string()),
    paymentId: v.optional(v.string()),
    refundId: v.optional(v.string()),
    disputeId: v.optional(v.string()),
    amount: v.optional(v.number()),
    currency: v.optional(v.string()),
  })
    .index("by_event_id", ["eventId"])
    // Dispute ordering: a release recorded before its hold (out-of-order
    // delivery) must stop the late hold from re-locking entitlement.
    .index("by_dispute_id", ["disputeId"])
    .index("by_received", ["receivedAt"]),

  /**
   * CI access tokens. Only the SHA-256 hash is stored — the raw token is
   * returned once at creation and never again. A token is scoped to one owner
   * and can only start scans that owner's plan covers.
   */
  api_tokens: defineTable({
    id: v.string(),
    ownerId: v.string(), // User.clerkId
    name: v.string(),
    prefix: v.string(), // visible identifier, e.g. scrut_ci_ab12
    tokenHash: v.string(), // sha256 hex
    createdAt: v.number(),
    lastUsedAt: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
  })
    .index("by_hash", ["tokenHash"])
    .index("by_token_id", ["id"])
    .index("by_owner_created", ["ownerId", "createdAt"]),
});
