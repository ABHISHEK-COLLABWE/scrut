import { NextResponse } from "next/server";
import type DodoPayments from "dodopayments";
import { prisma } from "@vibesec/db";
import { billingClient, planFieldsFor } from "@/lib/billing";

export const runtime = "nodejs";

type WebhookEvent = ReturnType<DodoPayments["webhooks"]["unwrap"]>;
type SubscriptionEvent = Extract<WebhookEvent, { type: `subscription.${string}` }>;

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
 */
export async function POST(req: Request) {
  const client = billingClient();
  if (!client) {
    return NextResponse.json(
      { error: "billing_unavailable", message: "Payments are not configured." },
      { status: 503 }
    );
  }

  const body = await req.text();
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

  // Anything that is not a subscription event (payments, refunds) leaves the
  // plan alone: the subscription snapshot already reflects what it means.
  if (!event.type.startsWith("subscription.")) {
    return NextResponse.json({ received: true });
  }

  const { data } = event as SubscriptionEvent;
  const fields = planFieldsFor(data);
  const clerkId =
    typeof data.metadata?.clerk_user_id === "string"
      ? data.metadata.clerk_user_id
      : null;
  const customerId = data.customer?.customer_id ?? null;

  const owner = await findOwner(customerId, clerkId, data.subscription_id);
  if (!owner) {
    // Acknowledged on purpose: the mapping cannot appear later for this
    // subscription, and a retry storm would not fix it.
    console.error(
      `[billing] no account for subscription ${data.subscription_id} (${event.type})`
    );
    return NextResponse.json({ received: true, unmatched: true });
  }

  const parsed = new Date(event.timestamp);
  const eventAt = Number.isNaN(parsed.getTime()) ? null : parsed;

  // Webhook delivery is retried, and retries can arrive out of order. Never
  // let a delayed `active` overwrite a newer cancellation.
  if (eventAt && owner.planEventAt && owner.planEventAt.getTime() > eventAt.getTime()) {
    return NextResponse.json({ received: true, stale: true });
  }

  const plan = {
    plan: fields.plan,
    planStatus: fields.planStatus,
    planRenewsAt: fields.planRenewsAt,
    planEventAt: eventAt,
    dodoSubscriptionId: data.subscription_id,
  };

  // Duplicate-purchase detection, not prevention: if this account already
  // carries a different paid subscription, someone paid twice (two tabs racing
  // the webhook, or two distinct intents). Entitlement applies either way; the
  // old and new ids go to the logs so the operator can refund in the dashboard.
  if (
    owner.dodoSubscriptionId &&
    owner.dodoSubscriptionId !== data.subscription_id &&
    fields.plan !== "free"
  ) {
    console.error(
      "[billing] second paid subscription on one account:",
      owner.dodoSubscriptionId,
      "→",
      data.subscription_id
    );
  }

  try {
    // Compare-and-set, not read-then-write: Dodo can deliver two events for one
    // subscription close together, and two invocations interleaving the earlier
    // read and this write could apply an older snapshot over a newer one. The
    // ordering guard lives in the WHERE, so exactly one of a racing pair wins.
    // An identical-timestamp replay (registered as 0 rows) is already applied —
    // the honest answer to it is `stale`.
    if (eventAt) {
      const applied = await prisma.user.updateMany({
        where: {
          clerkId: owner.clerkId,
          OR: [{ planEventAt: null }, { planEventAt: { lt: eventAt } }],
        },
        data: { ...plan, ...(customerId ? { dodoCustomerId: customerId } : {}) },
      });
      if (applied.count === 0) {
        // A newer event's write committed first; this delivery arrived late.
        return NextResponse.json({ received: true, stale: true });
      }
    } else {
      // No valid timestamp from Dodo — nothing to order the event against.
      await prisma.user.update({
        where: { clerkId: owner.clerkId },
        data: { ...plan, ...(customerId ? { dodoCustomerId: customerId } : {}) },
      });
    }
  } catch (err) {
    if (isUniqueViolation(err) && customerId) {
      // The customer id is already attached to another row (for example an
      // account re-created under a new Clerk id). Entitlement still wins;
      // drop the conflicting link and keep the plan update.
      console.error("[billing] customer id already linked; storing plan only");
      try {
        await prisma.user.update({ where: { clerkId: owner.clerkId }, data: plan });
      } catch (fallbackErr) {
        console.error("[billing] plan update failed", fallbackErr);
        return NextResponse.json({ error: "update_failed" }, { status: 500 });
      }
    } else {
      console.error("[billing] plan update failed", err);
      return NextResponse.json({ error: "update_failed" }, { status: 500 });
    }
  }

  return NextResponse.json({ received: true });
}

function signatureHeaders(req: Request): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const name of ["webhook-id", "webhook-signature", "webhook-timestamp"]) {
    const value = req.headers.get(name);
    if (value) headers[name] = value;
  }
  return headers;
}

async function findOwner(
  customerId: string | null,
  clerkId: string | null,
  subscriptionId: string | undefined
) {
  const select = { clerkId: true, planEventAt: true, dodoSubscriptionId: true } as const;
  if (customerId) {
    const byCustomer = await prisma.user.findUnique({
      where: { dodoCustomerId: customerId },
      select,
    });
    if (byCustomer) return byCustomer;
  }
  if (clerkId) {
    const byClerk = await prisma.user.findUnique({ where: { clerkId }, select });
    if (byClerk) return byClerk;
  }
  if (subscriptionId) {
    return prisma.user.findUnique({
      where: { dodoSubscriptionId: subscriptionId },
      select,
    });
  }
  return null;
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { code?: unknown }).code === "P2002"
  );
}
