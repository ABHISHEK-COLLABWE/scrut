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
import type { BillingInterval } from "./pricing";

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
  cached = new DodoPayments({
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
