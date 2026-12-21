import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import type DodoPayments from "dodopayments";
import { data } from "@scrut/db";
import {
  billingClient,
  isProProductId,
  planFieldsFor,
  proProductIds,
  webhookKeyConfigured,
} from "@/lib/billing";
import { trackFunnel } from "@/lib/funnel";

export const runtime = "nodejs";

type WebhookEvent = ReturnType<DodoPayments["webhooks"]["unwrap"]>;
type SubscriptionEvent = Extract<WebhookEvent, { type: `subscription.${string}` }>;

/** Dodo event snapshots are small; anything larger is not a delivery we accept. */
const MAX_WEBHOOK_BYTES = 1_000_000;
const MAX_EVENT_ID_LENGTH = 200;

interface EventMeta {
  eventId: string;
  eventAt: Date | null;
}

interface RefundPayload {
  refund_id?: unknown;
  payment_id?: unknown;
  customer?: { customer_id?: unknown } | null;
  amount?: unknown;
  currency?: unknown;
  metadata?: Record<string, unknown> | null;
}

interface DisputePayload {
  dispute_id?: unknown;
  payment_id?: unknown;
  amount?: unknown;
  currency?: unknown;
}

interface PaymentPayload {
  payment_id?: unknown;
  customer?: { customer_id?: unknown } | null;
  subscription_id?: unknown;
  subscription_ids?: unknown;
  total_amount?: unknown;
  currency?: unknown;
  product_cart?: Array<{ product_id?: unknown }> | null;
}

/**
 * Dodo → this app: the only place a subscription becomes Pro.
 *
 * The request is authenticated by Dodo's Standard Webhooks signature over the
 * raw body (`webhook-id`, `webhook-timestamp`, `webhook-signature`), verified
 * before anything is parsed — an unsigned POST must not be able to grant a
 * plan. Every subscription event carries the same snapshot, so the handler
 * applies one rule (`planFieldsFor`) rather than a state machine per event.
 *
 * The Dodo customer id is attached to the row at checkout, before the browser
 * is ever redirected, so the first subscription event matches on it. The Clerk
 * user id in the subscription metadata is the fallback (a subscription created
 * by hand in the Dodo dashboard has no pre-linked customer), then the Dodo
 * subscription id. Email is never used, because matching money to an account
 * by address is how a typo becomes someone else's upgrade.
 *
 * Hardening beyond the signature:
 *   - the `webhook-id` header is persisted transactionally with the state
 *     change (`billing_webhook_events`), so a redelivery is a no-op even
 *     inside the Standard Webhooks timestamp window;
 *   - only subscriptions to our configured Pro product ids can grant Pro;
 *   - refunds and disputes are no longer dropped: a succeeded refund or an
 *     open/lost dispute places a scoped hold that drops entitlement, and a
 *     dispute won/expired/cancelled releases it;
 *   - payments and unknown event types are written to the audit ledger
 *     without touching the plan;
 *   - bodies are capped before verification so an unauthenticated oversized
 *     POST cannot make the route buffer without bound.
 */
export async function POST(req: Request) {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_WEBHOOK_BYTES) {
    return NextResponse.json({ error: "payload_too_large" }, { status: 413 });
  }

  const client = billingClient();
  if (!client) {
    return NextResponse.json(
      { error: "billing_unavailable", message: "Payments are not configured." },
      { status: 503 }
    );
  }

  // The SDK throws when it has no key to verify with, which would report every
  // genuine delivery as a forged one. Name the real cause: a config gap.
  if (!webhookKeyConfigured()) {
    return NextResponse.json(
      { error: "billing_unavailable", message: "Webhook verification is not configured." },
      { status: 503 }
    );
  }

  // Stream with a hard byte cap: a declared content-length can be absent
  // (chunked), so `req.text()` would buffer an unbounded unauthenticated body.
  const body = await readBodyCapped(req, MAX_WEBHOOK_BYTES);
  if (body === null) {
    return NextResponse.json({ error: "payload_too_large" }, { status: 413 });
  }

  let event: WebhookEvent;
  try {
    event = client.webhooks.unwrap(body, { headers: signatureHeaders(req) });
  } catch (err) {
    console.warn(
      "[billing] webhook rejected:",
      err instanceof Error ? err.message : "invalid signature"
    );
    return NextResponse.json({ error: "invalid_signature" }, { status: 400 });
  }

  const meta: EventMeta = {
    eventId: eventIdFor(req, body),
    eventAt: parseEventTime((event as { timestamp?: unknown }).timestamp),
  };

  if (event.type.startsWith("subscription.")) {
    return handleSubscription(event as SubscriptionEvent, meta);
  }
  if (event.type === "refund.succeeded" || event.type === "refund.failed") {
    return handleRefund(
      client,
      event.type,
      (event as { data?: RefundPayload }).data,
      meta
    );
  }
  if (event.type.startsWith("dispute.")) {
    return handleDispute(
      client,
      event.type,
      (event as { data?: DisputePayload }).data,
      meta
    );
  }
  return handleObserved(event.type, (event as { data?: PaymentPayload }).data, meta);
}

async function handleSubscription(event: SubscriptionEvent, meta: EventMeta) {
  // A subscription to a product we do not sell as Pro (a one-time product, a
  // test product, a future tier) must never unlock Pro. With no Pro product
  // configured at all, report the config gap so the delivery is retried after
  // the operator fixes it rather than silently granting or dropping it.
  if (proProductIds().length === 0) {
    return NextResponse.json(
      { error: "billing_unavailable", message: "Payments are not configured." },
      { status: 503 }
    );
  }

  const { data: subscription } = event;
  const productId =
    typeof subscription.product_id === "string" ? subscription.product_id : null;
  const isProProduct = isProProductId(productId);
  const fields = planFieldsFor(subscription);
  const clerkId =
    typeof subscription.metadata?.clerk_user_id === "string"
      ? subscription.metadata.clerk_user_id
      : null;
  const customerId = subscription.customer?.customer_id ?? null;

  const owner = await findOwner(customerId, clerkId, subscription.subscription_id);
  if (!owner) {
    if (!isProProduct) {
      // A non-Pro subscription that maps to no account cannot grant anything;
      // keep the audit row and acknowledge instead of retry-looping.
      console.error(
        `[billing] ignoring subscription ${subscription.subscription_id} for non-Pro product`,
        productId
      );
      await safeRecord({
        ...meta,
        eventType: event.type,
        outcome: "ignored_product",
        customerId,
        subscriptionId: subscription.subscription_id ?? null,
      });
      return NextResponse.json({ received: true, ignored: true });
    }
    // Acknowledged on purpose: the mapping cannot appear later for this
    // subscription, and a retry storm would not fix it.
    console.error(
      `[billing] no account for subscription ${subscription.subscription_id} (${event.type})`
    );
    await safeRecord({
      ...meta,
      eventType: event.type,
      outcome: "unmatched",
      customerId,
      subscriptionId: subscription.subscription_id ?? null,
    });
    return NextResponse.json({ received: true, unmatched: true });
  }

  // Webhook delivery is retried, and retries can arrive out of order. Never
  // let a delayed `active` overwrite a newer cancellation.
  if (meta.eventAt && owner.planEventAt && owner.planEventAt.getTime() > meta.eventAt.getTime()) {
    await safeRecord({
      ...meta,
      eventType: event.type,
      outcome: "stale",
      ownerClerkId: owner.clerkId,
      customerId,
      subscriptionId: subscription.subscription_id ?? null,
    });
    return NextResponse.json({ received: true, stale: true });
  }

  // A subscription for a non-Pro product may only change entitlement when it
  // is the subscription already attached to this owner: a plan change on that
  // subscription must downgrade it (otherwise Pro would stick after leaving
  // our product), while a separate non-Pro subscription on the same Dodo
  // customer must neither grant nor revoke Pro.
  if (
    !isProProduct &&
    (!owner.dodoSubscriptionId ||
      owner.dodoSubscriptionId !== subscription.subscription_id)
  ) {
    console.error(
      `[billing] ignoring subscription ${subscription.subscription_id} for non-Pro product`,
      productId
    );
    await safeRecord({
      ...meta,
      eventType: event.type,
      outcome: "ignored_product",
      ownerClerkId: owner.clerkId,
      customerId,
      subscriptionId: subscription.subscription_id ?? null,
    });
    return NextResponse.json({ received: true, ignored: true });
  }
  const effectivePlan = isProProduct ? fields.plan : "free";

  // Duplicate-purchase detection, not prevention: if this account already
  // carries a different paid subscription, someone paid twice (two tabs racing
  // the webhook, or two distinct intents). Entitlement applies either way; the
  // old and new ids go to the logs so the operator can refund in the dashboard.
  if (
    owner.dodoSubscriptionId &&
    owner.dodoSubscriptionId !== subscription.subscription_id &&
    effectivePlan !== "free"
  ) {
    console.error(
      "[billing] second paid subscription on one account:",
      owner.dodoSubscriptionId,
      "→",
      subscription.subscription_id
    );
  }

  try {
    // The timestamp ordering guard and the event-id dedupe live inside the
    // mutation, which is serializable: two events for one subscription
    // arriving close together cannot interleave an older snapshot over a
    // newer one, and a redelivered event is recorded once.
    const outcome = await data.users.applyPlan({
      clerkId: owner.clerkId,
      plan: effectivePlan,
      planStatus: fields.planStatus,
      planRenewsAt: fields.planRenewsAt,
      planEventAt: meta.eventAt,
      dodoCustomerId: customerId,
      dodoSubscriptionId: subscription.subscription_id,
      eventId: meta.eventId,
      eventType: event.type,
    });
    if (outcome === "duplicate") {
      return NextResponse.json({ received: true, duplicate: true });
    }
    if (outcome === "stale") {
      // A newer event's write committed first; this delivery arrived late.
      return NextResponse.json({ received: true, stale: true });
    }
    if (outcome === "missing") {
      // The row vanished between the lookup and the write. Acknowledged: a
      // retry would only re-run the same lookup.
      console.error(`[billing] account ${owner.clerkId} disappeared before the plan write`);
      return NextResponse.json({ received: true, unmatched: true });
    }
    if (outcome === "conflict") {
      // This subscription id already belongs to a different account. Never
      // mirror it onto a second row; acknowledge and alert the operator.
      console.error(
        "[billing] subscription already attached to another account:",
        subscription.subscription_id
      );
      return NextResponse.json({ received: true, conflict: true });
    }
  } catch (err) {
    console.error("[billing] plan update failed", err);
    return NextResponse.json({ error: "update_failed" }, { status: 500 });
  }

  // The only subscription event that means "money is in" is an active Pro
  // snapshot; everything else (past_due, cancelled, expired, downgraded) is
  // an update. The event is best-effort and must not turn a successful plan
  // write into a 500.
  if (effectivePlan === "pro" && fields.planStatus === "active") {
    trackFunnel("subscription_active", { ownerId: owner.clerkId });
  } else {
    trackFunnel("subscription_updated", {
      ownerId: owner.clerkId,
      props: { status: fields.planStatus },
    });
  }

  return NextResponse.json({ received: true });
}

async function handleRefund(
  client: DodoPayments,
  type: "refund.succeeded" | "refund.failed",
  refund: RefundPayload | undefined,
  meta: EventMeta
) {
  const refundId = str(refund?.refund_id);
  const paymentId = str(refund?.payment_id);
  const customerId = str(refund?.customer?.customer_id);
  const amount = num(refund?.amount);
  const currency = str(refund?.currency);

  if (type === "refund.failed") {
    // No money moved back: leave entitlement alone, keep the audit trail.
    await safeRecord({
      ...meta,
      eventType: type,
      outcome: "refund_failed",
      customerId,
      paymentId,
      refundId,
      amount,
      currency,
    });
    return NextResponse.json({ received: true });
  }

  if (!refundId) {
    console.error("[billing] refund.succeeded without a refund_id");
    await safeRecord({
      ...meta,
      eventType: type,
      outcome: "ignored_malformed",
      customerId,
      paymentId,
    });
    return NextResponse.json({ received: true });
  }

  const clerkFromMeta = str(refund?.metadata?.clerk_user_id);
  const owner = await findOwner(customerId, clerkFromMeta, null);
  if (!owner) {
    console.error("[billing] no account for refund", refundId, customerId ?? "(no customer)");
    await safeRecord({
      ...meta,
      eventType: type,
      outcome: "unmatched",
      customerId,
      paymentId,
      refundId,
      amount,
      currency,
    });
    return NextResponse.json({ received: true, unmatched: true });
  }

  // Scope the hold to the subscription the refunded payment belonged to.
  // Dodo's refund payload names only the payment, so resolve it from the
  // payment record. If that lookup fails, fall back to the account's current
  // subscription (conservative: withholding access beats leaving it unlocked).
  let refundedSubscriptionId: string | null = owner.dodoSubscriptionId ?? null;
  if (paymentId) {
    try {
      const payment = (await client.payments.retrieve(
        paymentId
      )) as unknown as PaymentPayload;
      const resolved =
        str(payment?.subscription_id) ??
        (Array.isArray(payment?.subscription_ids)
          ? str(payment.subscription_ids[0])
          : null);
      if (resolved) refundedSubscriptionId = resolved;
    } catch (err) {
      console.warn(
        "[billing] refund payment lookup failed; scoping hold to current subscription",
        err
      );
    }
  }

  try {
    const outcome = await data.billing.applyHold({
      eventId: meta.eventId,
      eventType: type,
      eventAt: meta.eventAt,
      clerkId: owner.clerkId,
      kind: "refund",
      action: "hold",
      holdRef: refundId,
      subscriptionId: refundedSubscriptionId,
      customerId,
      paymentId,
      refundId,
      amount,
      currency,
    });
    if (outcome === "duplicate") {
      return NextResponse.json({ received: true, duplicate: true });
    }
    if (outcome === "missing") {
      return NextResponse.json({ received: true, unmatched: true });
    }
  } catch (err) {
    console.error("[billing] refund hold failed", err);
    return NextResponse.json({ error: "update_failed" }, { status: 500 });
  }

  trackFunnel("subscription_updated", { ownerId: owner.clerkId, props: { status: "refunded" } });
  return NextResponse.json({ received: true });
}

/** Dispute events that mean the customer's money is (or may be) reversed. */
const DISPUTE_HOLD_EVENTS = new Set([
  "dispute.opened",
  "dispute.challenged",
  "dispute.accepted",
  "dispute.lost",
]);
/** Dispute events that resolve in the merchant's favour (or are withdrawn). */
const DISPUTE_RELEASE_EVENTS = new Set([
  "dispute.won",
  "dispute.expired",
  "dispute.cancelled",
]);

async function handleDispute(
  client: DodoPayments,
  type: string,
  dispute: DisputePayload | undefined,
  meta: EventMeta
) {
  const disputeId = str(dispute?.dispute_id);
  const paymentId = str(dispute?.payment_id);
  const amount = num(dispute?.amount);
  const currency = str(dispute?.currency);

  const action = DISPUTE_HOLD_EVENTS.has(type)
    ? ("hold" as const)
    : DISPUTE_RELEASE_EVENTS.has(type)
      ? ("release" as const)
      : null;
  if (!action) {
    console.warn("[billing] unknown dispute event", type);
    await safeRecord({
      ...meta,
      eventType: type,
      outcome: "ignored_unknown_event",
      paymentId,
      disputeId,
      amount,
      currency,
    });
    return NextResponse.json({ received: true });
  }

  if (!disputeId || !paymentId) {
    console.error(`[billing] ${type} without dispute_id/payment_id`);
    await safeRecord({
      ...meta,
      eventType: type,
      outcome: "ignored_malformed",
      paymentId,
      disputeId,
    });
    return NextResponse.json({ received: true });
  }

  // Dispute payloads carry only the payment id. Resolve the payment through
  // Dodo to get its customer/subscription; a transient lookup failure returns
  // 500 so Dodo retries rather than dropping a dispute that should hold Pro.
  let payment: PaymentPayload;
  try {
    payment = (await client.payments.retrieve(paymentId)) as unknown as PaymentPayload;
  } catch (err) {
    // A payment Dodo says does not exist will never resolve; acking prevents a
    // retry storm. Other errors (outage/timeout) are retryable.
    if (isNotFound(err)) {
      console.error("[billing] dispute payment not found", paymentId);
      await safeRecord({
        ...meta,
        eventType: type,
        outcome: "unmatched",
        paymentId,
        disputeId,
        amount,
        currency,
      });
      return NextResponse.json({ received: true, unmatched: true });
    }
    console.error("[billing] dispute payment lookup failed", err);
    return NextResponse.json({ error: "lookup_failed" }, { status: 500 });
  }

  const customerId = str(payment.customer?.customer_id);
  const subscriptionId =
    str(payment.subscription_id) ??
    (Array.isArray(payment.subscription_ids) ? str(payment.subscription_ids[0]) : null);

  let owner = customerId ? await data.users.getByCustomer(customerId) : null;
  if (!owner && subscriptionId) {
    owner = await data.users.getBySubscription(subscriptionId);
  }
  if (!owner) {
    console.error("[billing] no account for dispute", disputeId, customerId ?? "(no customer)");
    await safeRecord({
      ...meta,
      eventType: type,
      outcome: "unmatched",
      customerId,
      subscriptionId,
      paymentId,
      disputeId,
      amount,
      currency,
    });
    return NextResponse.json({ received: true, unmatched: true });
  }

  try {
    const outcome = await data.billing.applyHold({
      eventId: meta.eventId,
      eventType: type,
      eventAt: meta.eventAt,
      clerkId: owner.clerkId,
      kind: "dispute",
      action,
      holdRef: disputeId,
      subscriptionId: subscriptionId ?? owner.dodoSubscriptionId ?? null,
      customerId,
      paymentId,
      disputeId,
      amount,
      currency,
    });
    if (outcome === "duplicate") {
      return NextResponse.json({ received: true, duplicate: true });
    }
    if (outcome === "missing") {
      return NextResponse.json({ received: true, unmatched: true });
    }
    if (outcome === "stale") {
      // A resolution for this dispute was recorded first; a late hold loses.
      return NextResponse.json({ received: true, stale: true });
    }
  } catch (err) {
    console.error("[billing] dispute hold failed", err);
    return NextResponse.json({ error: "update_failed" }, { status: 500 });
  }

  trackFunnel("subscription_updated", {
    ownerId: owner.clerkId,
    props: { status: action === "hold" ? "disputed" : "dispute_resolved" },
  });
  return NextResponse.json({ received: true });
}

/**
 * Payments and event types outside the entitlement surface. Audit only: the
 * subscription snapshot remains the single writer of `plan`.
 */
async function handleObserved(
  type: string,
  payload: PaymentPayload | undefined,
  meta: EventMeta
) {
  const customerId = str(payload?.customer?.customer_id);
  const paymentId = str(payload?.payment_id);
  const subscriptionId =
    str(payload?.subscription_id) ??
    (Array.isArray(payload?.subscription_ids) ? str(payload.subscription_ids[0]) : null);
  const amount = num(payload?.total_amount);
  const currency = str(payload?.currency);

  // Best-effort owner attribution; a ledger row is still useful without it.
  let owner: { clerkId: string } | null = null;
  try {
    owner = await findOwner(customerId, null, subscriptionId);
  } catch (err) {
    console.warn("[billing] audit owner lookup failed", err);
  }

  const outcome = type.startsWith("payment.") ? "payment_observed" : "ignored";
  const recorded = await safeRecord({
    ...meta,
    eventType: type,
    outcome,
    ownerClerkId: owner?.clerkId ?? null,
    customerId,
    subscriptionId,
    paymentId,
    amount,
    currency,
  });
  if (recorded === "duplicate") {
    return NextResponse.json({ received: true, duplicate: true });
  }
  return NextResponse.json({ received: true });
}

/**
 * Audit-only ledger write. Never lets a ledger outage change the response for
 * an event that did not mutate entitlement.
 */
async function safeRecord(input: {
  eventId: string;
  eventType: string;
  eventAt: Date | null;
  outcome: string;
  ownerClerkId?: string | null;
  customerId?: string | null;
  subscriptionId?: string | null;
  paymentId?: string | null;
  refundId?: string | null;
  disputeId?: string | null;
  amount?: number | null;
  currency?: string | null;
}): Promise<"recorded" | "duplicate" | "failed"> {
  try {
    return await data.billing.recordEvent(input);
  } catch (err) {
    console.warn("[billing] ledger write failed", err);
    return "failed";
  }
}

async function readBodyCapped(req: Request, maxBytes: number): Promise<string | null> {
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      void reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8");
}

function signatureHeaders(req: Request): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const name of ["webhook-id", "webhook-signature", "webhook-timestamp"]) {
    const value = req.headers.get(name);
    if (value) headers[name] = value;
  }
  return headers;
}

/**
 * The Standard Webhooks event id is the dedupe key. If a proxy ever strips or
 * mangles the header, fall back to a content hash so a retried delivery still
 * dedupes deterministically.
 */
function eventIdFor(req: Request, body: string): string {
  const header = req.headers.get("webhook-id")?.trim();
  if (header && header.length <= MAX_EVENT_ID_LENGTH) return header;
  return `sha256:${createHash("sha256").update(body).digest("hex")}`;
}

function parseEventTime(value: unknown): Date | null {
  if (typeof value !== "string") return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function num(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  // Dodo sends some amounts as decimal strings.
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function isNotFound(err: unknown): boolean {
  return (err as { status?: unknown } | null)?.status === 404;
}

async function findOwner(
  customerId: string | null,
  clerkId: string | null,
  subscriptionId: string | null | undefined
) {
  if (customerId) {
    const byCustomer = await data.users.getByCustomer(customerId);
    if (byCustomer) return byCustomer;
  }
  if (clerkId) {
    const byClerk = await data.users.getByClerk(clerkId);
    if (byClerk) return byClerk;
  }
  if (subscriptionId) {
    return data.users.getBySubscription(subscriptionId);
  }
  return null;
}
