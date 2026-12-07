import { NextResponse } from "next/server";
import type DodoPayments from "dodopayments";
import { data } from "@scrut/db";
import { billingClient, planFieldsFor, webhookKeyConfigured } from "@/lib/billing";
import { trackFunnel } from "@/lib/funnel";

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

  // The SDK throws when it has no key to verify with, which would report every
  // genuine delivery as a forged one. Name the real cause: a config gap.
  if (!webhookKeyConfigured()) {
    return NextResponse.json(
      { error: "billing_unavailable", message: "Webhook verification is not configured." },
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

  const { data: subscription } = event as SubscriptionEvent;
  const fields = planFieldsFor(subscription);
  const clerkId =
    typeof subscription.metadata?.clerk_user_id === "string"
      ? subscription.metadata.clerk_user_id
      : null;
  const customerId = subscription.customer?.customer_id ?? null;

  const owner = await findOwner(customerId, clerkId, subscription.subscription_id);
  if (!owner) {
    // Acknowledged on purpose: the mapping cannot appear later for this
    // subscription, and a retry storm would not fix it.
    console.error(
      `[billing] no account for subscription ${subscription.subscription_id} (${event.type})`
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

  // Duplicate-purchase detection, not prevention: if this account already
  // carries a different paid subscription, someone paid twice (two tabs racing
  // the webhook, or two distinct intents). Entitlement applies either way; the
  // old and new ids go to the logs so the operator can refund in the dashboard.
  if (
    owner.dodoSubscriptionId &&
    owner.dodoSubscriptionId !== subscription.subscription_id &&
    fields.plan !== "free"
  ) {
    console.error(
      "[billing] second paid subscription on one account:",
      owner.dodoSubscriptionId,
      "→",
      subscription.subscription_id
    );
  }

  try {
    // The timestamp ordering guard lives inside the mutation, which is
    // serializable: two events for one subscription arriving close together
    // cannot interleave an older snapshot over a newer one. An identical-
    // timestamp replay (reported as "stale") is already applied — the honest
    // answer to it is `stale`.
    const outcome = await data.users.applyPlan({
      clerkId: owner.clerkId,
      plan: fields.plan,
      planStatus: fields.planStatus,
      planRenewsAt: fields.planRenewsAt,
      planEventAt: eventAt,
      dodoCustomerId: customerId,
      dodoSubscriptionId: subscription.subscription_id,
    });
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
  } catch (err) {
    console.error("[billing] plan update failed", err);
    return NextResponse.json({ error: "update_failed" }, { status: 500 });
  }

  // The only subscription event that means "money is in" is an active Pro
  // snapshot; everything else (past_due, cancelled, expired) is an update. The
  // event is best-effort and must not turn a successful plan write into a 500.
  if (fields.plan === "pro" && fields.planStatus === "active") {
    trackFunnel("subscription_active", { ownerId: owner.clerkId });
  } else {
    trackFunnel("subscription_updated", {
      ownerId: owner.clerkId,
      props: { status: fields.planStatus },
    });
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
