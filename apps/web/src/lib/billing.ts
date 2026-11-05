/**
 * Dodo Payments — checkout, subscriptions, and the entitlement rule.
 *
 * Clerk still owns identity; Dodo owns money. A Dodo subscription is the only
 * source of Pro: the webhook writes its status onto the User row, and every
 * gate reads that row (`lib/auth.ts`), never a client flag and never a Clerk
 * billing claim. Stripe is not available to merchants in India, which is why
 * the payment step redirects to Dodo's hosted checkout instead of mounting a
 * card form in this document.
 *
 * Without DODO_PAYMENTS_API_KEY (and the Pro product id) the client is null:
 * the app keeps running on the free allowance, checkout returns 503, and the
 * pricing card's upgrade action reports that payments are not configured.
 */
import DodoPayments from "dodopayments";
import type { ClientOptions } from "dodopayments";
import type { BillingInterval } from "./pricing";

/**
 * The generated client only sends an `Idempotency-Key` transport header when
 * this protected field is set — there is no public option for it, so a
 * subclass is the sanctioned hook. Worth one awkward line: the Dodo API
 * records the key it receives on created records (`idempotency_key: "The
 * request's idempotency key"`), so enabling the header makes every minting
 * call carry a one-key-per-logical-request guarantee, deduped server-side when
 * its idempotency store honors the header and merely correlated when a call
 * must be retried by the SDK itself (whose retries reuse the same options
 * object, hence the same key).
 */
class IdempotentDodo extends DodoPayments {
  constructor(options?: ClientOptions) {
    super(options);
    this.idempotencyHeader = "Idempotency-Key";
  }
}

/** Dodo's hosted checkout is a different origin, so the browser is redirected. */
let cached: DodoPayments | null = null;

export function billingClient(): DodoPayments | null {
  if (cached) return cached;
  // DODO_LIVE_PAYMENT_KEY is an operator-saved alias for the same secret; the
  // canonical name wins so a later rename needs no code change.
  const bearerToken = (
    process.env.DODO_PAYMENTS_API_KEY ?? process.env.DODO_LIVE_PAYMENT_KEY
  )?.trim();
  if (!bearerToken) return null;
  cached = new IdempotentDodo({
    bearerToken,
    webhookKey: process.env.DODO_PAYMENTS_WEBHOOK_KEY?.trim() || null,
    // Test mode is the safe default: an operator who pastes a key but forgets
    // the environment must not start charging real cards.
    environment:
      process.env.DODO_PAYMENTS_ENVIRONMENT?.trim() === "live_mode"
        ? "live_mode"
        : "test_mode",
    // Bound network behavior: the SDK's defaults (2 retries, effectively
    // unbounded timeout) mean a hung Dodo call could pin a serverless request
    // — and its caller waiting on 'Opening checkout…' — for minutes. One
    // fast retry and a 20s ceiling fail the click into actionable UI instead.
    maxRetries: 1,
    timeout: 20_000,
  });
  return cached;
}

/** One customer-mint key per account, forever. Retries replay the same mint. */
export const customerIdempotencyKey = (clerkId: string): string => `cust:${clerkId}`;

/**
 * True when the Dodo webhook signing key is present.
 *
 * Without it the SDK refuses to verify, so every genuine delivery would be
 * rejected as a forged one (400) instead of reading as a config gap (503).
 */
export function webhookKeyConfigured(): boolean {
  return Boolean(process.env.DODO_PAYMENTS_WEBHOOK_KEY?.trim());
}

/**
 * Billing configuration for /api/health — names only, never secrets.
 *
 * A deployment with an API key but no webhook key can take money it cannot
 * grant Pro for; reporting that mismatch here is the fix.
 */
export function describeBillingConfig(): {
  configured: boolean;
  webhookKey: "present" | "missing" | "n/a";
} {
  const configured = Boolean(
    (process.env.DODO_PAYMENTS_API_KEY ?? process.env.DODO_LIVE_PAYMENT_KEY)?.trim()
  );
  if (!configured) return { configured: false, webhookKey: "n/a" };
  return { configured: true, webhookKey: webhookKeyConfigured() ? "present" : "missing" };
}

/**
 * One checkout-mint key per logical press. Only when the browser supplies no
 * per-press id does time do the work instead: a 5-minute bucket converges
 * thundering retries of the same moment (the deployment-replay case) while
 * still letting a user who cancelled and came back later mint a fresh session.
 *
 * The interval rides along in every key so the same press cannot be replayed
 * to mint a checkout for the other plan, and the account id guards the bucket
 * against cross-user key collisions.
 */
export function checkoutIdempotencyKey(args: {
  requestId?: string | null;
  ownerId: string;
  interval: BillingInterval;
}): string {
  if (args.requestId) return `checkout:${args.interval}:${args.requestId}`;
  const bucket = Math.floor(Date.now() / 300_000).toString(36);
  return `checkout:${args.interval}:${args.ownerId}:${bucket}`;
}

/** How fresh a payment still counts as covering the webhook's landing lag. */
const PAID_GATE_WINDOW_MS = 15 * 60 * 1000;

export type RecentPaymentGate =
  | { kind: "paid"; paymentId: string }
  | { kind: "pending"; paymentId: string; status: string };

/**
 * Ask Dodo, not the database, whether money already moved on this intent.
 *
 * The webhook is the plan's single writer and Dodo itself refuses to charge a
 * checkout session twice (`CHECKOUT_SESSION_CONSUMED`), so the ledger cannot
 * be corrupted. But the webhook is asynchronous: in the gap between the first
 * payment landing and the first webhook applying, the row still reads free
 * while `isProRow` cannot stop a second tab from minting yet another payable
 * session — two paid subscriptions is the one duplicate this app could not
 * catch from home. Querying the payments list for this customer × product
 * closes that window at mint time.
 *
 * Failing open on any Dodo error: availability beats certainty here, and the
 * rate limit + already-pro + webhook state machine remain the guards that
 * always run.
 */
export async function recentPaymentGate(
  client: DodoPayments,
  customerId: string,
  productId: string
): Promise<RecentPaymentGate | null> {
  try {
    const page = await client.payments.list({
      customer_id: customerId,
      product_id: productId,
      created_at_gte: new Date(Date.now() - PAID_GATE_WINDOW_MS).toISOString(),
      page_size: 25,
    });
    let pending: RecentPaymentGate | null = null;
    for await (const payment of page) {
      const status = payment.status;
      if (!status) continue;
      if (status === "succeeded") {
        // Fresh money it is. The subscription is already live on Dodo's side;
        // the webhook applies the entitlement within seconds.
        return { kind: "paid", paymentId: payment.payment_id };
      }
      if (status !== "failed" && status !== "cancelled") {
        pending = { kind: "pending", paymentId: payment.payment_id, status };
      }
    }
    return pending;
  } catch (err) {
    console.warn("[billing] payment gate could not be read; continuing", err);
    return null;
  }
}

/** The subscription product for an interval, created in the Dodo dashboard. */
export function proProductId(interval: BillingInterval = "month"): string {
  const id =
    interval === "year"
      ? process.env.DODO_PRO_YEARLY_PRODUCT_ID
      : process.env.DODO_PRO_PRODUCT_ID;
  return id?.trim() ?? "";
}

/**
 * Dodo keeps the billing interval on the product, so the annual plan is a
 * second product rather than a checkout option. The landing is prerendered and
 * reads this at build time: until the id is set, the yearly toggle stays off
 * instead of selling a plan checkout cannot start.
 */
export function yearlyPlanAvailable(): boolean {
  return Boolean(proProductId("year"));
}

export function billingConfigured(): boolean {
  return Boolean(billingClient() && proProductId("month"));
}

/** Absolute origin for checkout return links. */
export function appUrl(): string {
  const configured = process.env.APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}

/**
 * Is this subscription status worth Pro access right now?
 *
 * `past_due` is Dodo's grace window — the card failed but the subscription is
 * still being retried, so cutting access mid-dunning punishes a customer whose
 * bank is the problem. `cancelled` means "will not renew": access survives to
 * the end of the paid period, then stops. Everything else (expired, failed,
 * on_hold, paused, pending) is free.
 */
export function hasProAccess(
  status: string,
  renewsAt: Date | null,
  now: number = Date.now()
): boolean {
  if (status === "active" || status === "past_due") return true;
  if (status === "cancelled") {
    return renewsAt !== null && renewsAt.getTime() > now;
  }
  return false;
}

/** The User-row shape every entitlement check needs. */
export interface PlanRow {
  plan: string;
  planStatus: string;
  planRenewsAt: Date | null;
}

/** The dashboard's billing card, assembled from the same row. */
export interface BillingSummary {
  isPro: boolean;
  /** A Dodo customer + subscription exist, so the portal can be opened. */
  canManage: boolean;
  /** Epoch ms of the paid period's end, or null. */
  renewsAt: number | null;
  /** The subscription is set not to renew; Pro runs to `renewsAt`. */
  cancelled: boolean;
}

/** Re-check the date, not just the stored flag: a lapsed cancellation is free. */
export function isProRow(row: PlanRow): boolean {
  return row.plan === "pro" && hasProAccess(row.planStatus, row.planRenewsAt);
}

/** The subset of Dodo's subscription payload the webhook stores. */
export interface DodoSubscriptionState {
  status: string;
  next_billing_date?: string | null;
  subscription_id?: string | null;
  customer?: { customer_id?: string | null } | null;
  metadata?: Record<string, unknown> | null;
}

export interface PlanFields {
  plan: "free" | "pro";
  planStatus: string;
  planRenewsAt: Date | null;
  pro: boolean;
}

/**
 * Translate a Dodo subscription snapshot into the columns on User.
 *
 * Dodo sends the period end in `next_billing_date`; a cancelled subscription
 * keeps that date, which is exactly what lets Pro outlive the cancellation
 * until the customer has had the month they paid for.
 */
export function planFieldsFor(
  subscription: DodoSubscriptionState,
  now: number = Date.now()
): PlanFields {
  const status = subscription.status;
  const parsed = subscription.next_billing_date
    ? new Date(subscription.next_billing_date)
    : null;
  const renewsAt = parsed && !Number.isNaN(parsed.getTime()) ? parsed : null;
  const pro = hasProAccess(status, renewsAt, now);
  return {
    plan: pro ? "pro" : "free",
    planStatus: status,
    planRenewsAt: renewsAt,
    pro,
  };
}
