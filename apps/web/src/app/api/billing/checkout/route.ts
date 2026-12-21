import { NextResponse } from "next/server";
import { data } from "@scrut/db";
import { ensureUser, getOwnerId } from "@/lib/auth";
import {
  accountEligible,
  appUrl,
  billingClient,
  checkoutIdempotencyKey,
  customerIdempotencyKey,
  isProRow,
  proProductId,
  proProductIds,
  recentPaymentGate,
} from "@/lib/billing";
import type { BillingInterval } from "@/lib/pricing";
import { rateLimit, tooMany } from "@/lib/rate-limit";
import { arcjetGuard } from "@/lib/arcjet";
import { trackFunnel } from "@/lib/funnel";

export const runtime = "nodejs";

/**
 * Start a Pro subscription.
 *
 * The browser is redirected to Dodo's hosted checkout — there is no card form
 * in this document, which is the point: Dodo is the merchant of record and
 * Stripe is not available to merchants in India.
 *
 * The body picks the interval only (`{ "interval": "month" | "year" }`): Dodo
 * keeps the interval on the product, so each plan is its own product id and the
 * price never comes from the client.
 *
 * The Dodo customer is created here and its id stored on the row BEFORE the
 * redirect, so the first subscription webhook can be matched by customer id
 * alone. Checkout metadata still carries the Clerk id as a second signal, but
 * entitlement does not depend on metadata surviving onto the subscription.
 *
 * The response is the checkout URL, never a client-side plan flag: entitlement
 * changes only when Dodo confirms the money moved.
 */
export async function POST(req: Request) {
  // Edge rules first: WAF/bot inspection and a fleet-wide per-IP window that
  // the per-process limiter below cannot provide.
  const blocked = await arcjetGuard(req);
  if (blocked) return blocked;

  const ownerId = await getOwnerId();
  if (!ownerId) {
    return NextResponse.json(
      { error: "unauthorized", message: "Sign in to upgrade." },
      { status: 401 }
    );
  }

  const body = (await req.json().catch(() => null)) as
    | { interval?: unknown; requestId?: unknown }
    | null;
  // Absent (old cached bundles) still means monthly; any other value is a
  // malformed request and refused instead of silently coerced.
  if (
    body?.interval !== undefined &&
    body.interval !== "month" &&
    body.interval !== "year"
  ) {
    return NextResponse.json(
      { error: "invalid_interval", message: "Choose monthly or annual billing." },
      { status: 400 }
    );
  }
  const interval: BillingInterval = body?.interval === "year" ? "year" : "month";
  // A per-press id minted by the browser (old cached bundles send none; time
  // bucketing then takes over — see checkoutIdempotencyKey). Format-bounded
  // before it becomes part of an API key.
  const requestId =
    typeof body?.requestId === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.requestId)
      ? body.requestId
      : null;

  const client = billingClient();
  const productId = proProductId(interval);
  if (!client || !productId) {
    return NextResponse.json(
      {
        error: "billing_unavailable",
        message:
          interval === "year"
            ? "Annual billing is not available yet. Try monthly, or try again later."
            : "Payments are not configured yet. Try again later.",
      },
      { status: 503 }
    );
  }

  const rl = rateLimit(`billing:checkout:${ownerId}`, 5, 60_000);
  if (!rl.ok) {
    return tooMany(rl.retryAfterSec, "Too many checkout attempts. Try again in a minute.");
  }

  // The row may not exist yet — a visitor can upgrade before ever scanning.
  // One backend read in the common case: most callers already have a row, so
  // Clerk's profile mirror (a network call) only runs when one must be born.
  let user = await data.users.getByClerk(ownerId);
  if (!user) {
    await ensureUser();
    user = await data.users.getByClerk(ownerId);
  }
  if (!user) {
    return NextResponse.json(
      { error: "account_missing", message: "Could not load your account. Try again." },
      { status: 500 }
    );
  }

  // Suspended/disabled accounts cannot start a paid flow, regardless of the
  // subscription state still mirrored from Dodo.
  if (!accountEligible(user)) {
    return NextResponse.json(
      {
        error: "account_suspended",
        message: "This account cannot start a checkout. Please contact support.",
      },
      { status: 403 }
    );
  }

  // A second subscription would bill twice and leave two webhooks updating
  // one row. Send the existing subscriber to the dashboard instead.
  if (isProRow(user)) {
    return NextResponse.json(
      {
        error: "already_pro",
        message: "This account is already on Pro.",
        url: "/dashboard",
      },
      { status: 409 }
    );
  }

  const name = [user.firstName, user.lastName].filter(Boolean).join(" ").trim();

  // Link the Dodo customer to this row before checkout so the webhook never has
  // to guess. A failure here is not fatal: checkout still runs, and the
  // metadata fallback in the webhook catches the subscription.
  const linkCustomer = async (): Promise<string | null> => {
    try {
      const customer = await client.customers.create(
        {
          email: user.email,
          name: name || user.email,
          metadata: { clerk_user_id: user.clerkId, interval },
        },
        // One key per account: the mint is a logical once-per-account action,
        // so replaying this request can never stack a second customer.
        { idempotencyKey: customerIdempotencyKey(user.clerkId) }
      );
      // First writer wins: a concurrent checkout may have linked already. The
      // mutation returns the id it ends up holding — no second read needed.
      // A conflict means this Dodo customer is already attached to a DIFFERENT
      // account: never bind or charge it for this one, and never fall through
      // to an unlinked checkout whose webhook would have to guess the owner.
      const claim = await data.users.claimCustomer(user.clerkId, customer.customer_id);
      if (claim.conflict) {
        console.error(
          "[billing] Dodo customer already linked to another account:",
          customer.customer_id
        );
        throw new CustomerLinkConflictError(customer.customer_id);
      }
      return claim.linked ?? customer.customer_id;
    } catch (err) {
      if (err instanceof CustomerLinkConflictError) throw err;
      console.warn("[billing] could not pre-create Dodo customer", err);
      return null;
    }
  };

  // One stable key per logical press. A retry of this exact request — a
  // serverless re-invocation, a lost response resurfaced by an HTTP retry —
  // mints one checkout, not a second session for the same click.
  const mintKey = checkoutIdempotencyKey({ requestId, ownerId, interval });

  const startCheckout = (customerId: string | null) =>
    client.checkoutSessions.create(
      {
        product_cart: [{ product_id: productId, quantity: 1 }],
        customer: customerId
          ? { customer_id: customerId }
          : { email: user.email, ...(name ? { name } : {}) },
        metadata: { clerk_user_id: user.clerkId, intent: mintKey },
        return_url: `${appUrl()}/dashboard?billing=success`,
        cancel_url: `${appUrl()}/#pricing`,
      },
      { idempotencyKey: mintKey }
    );

  let customerId: string | null;
  try {
    customerId = user.dodoCustomerId ?? (await linkCustomer());
  } catch (err) {
    if (err instanceof CustomerLinkConflictError) return billingConflict();
    throw err;
  }

  // Live double-charge guard. The webhook is the plan's only writer and Dodo
  // refuses to charge a session twice, but the webhook lands seconds late: in
  // that gap `isProRow` still reads free, and a second tab could mint (and pay)
  // another session. Ask Dodo directly whether money moved or is moving.
  if (customerId) {
    const gate = await recentPaymentGate(client, customerId, proProductIds());
    if (gate?.kind === "paid") {
      console.error(
        "[billing] payment succeeded but no webhook has applied yet:",
        gate.paymentId
      );
      return NextResponse.json(
        {
          error: "already_pro",
          message:
            "Your payment went through — Pro unlocks within a minute. If this keeps showing, contact support.",
          url: "/dashboard",
        },
        { status: 409 }
      );
    }
    if (gate?.kind === "pending") {
      // A payment is mid-course (usually the 3-D Secure screen in another tab).
      // Blocking here is what prevents finishing the second session and being
      // billed twice. Not a redirect: the actionable answer is the message, and
      // the first tab stays usable.
      return NextResponse.json(
        {
          error: "payment_pending",
          message:
            "A payment for this account is already in progress. Finish it, or wait a minute and try again.",
        },
        { status: 423 }
      );
    }
  }

  try {
    let session: Awaited<ReturnType<typeof startCheckout>>;
    try {
      session = await startCheckout(customerId);
    } catch (err) {
      // Customer ids are mode-scoped: one minted in live mode does not exist in
      // test mode (and vice versa), so a pasted key toggle would otherwise pin
      // this account to a permanent 404. Forget it, mint one in the mode this
      // key belongs to, and retry once.
      if (!customerId || !isUnknownCustomer(err)) throw err;
      await data.users.clearCustomer(user.clerkId, customerId);
      try {
        customerId = await linkCustomer();
      } catch (linkErr) {
        if (linkErr instanceof CustomerLinkConflictError) return billingConflict();
        throw linkErr;
      }
      session = await startCheckout(customerId);
    }
    if (!session.checkout_url) {
      throw new Error("Dodo returned no checkout URL");
    }
    trackFunnel("checkout_started", { ownerId, props: { interval } });
    return NextResponse.json({ url: session.checkout_url });
  } catch (err) {
    console.error("[billing] checkout failed", err);
    return NextResponse.json(
      { error: "checkout_failed", message: "Could not start checkout. Try again." },
      { status: 502 }
    );
  }
}

/** The Dodo customer minted for this account is already bound elsewhere. */
class CustomerLinkConflictError extends Error {
  constructor(customerId: string) {
    super(`Dodo customer ${customerId} is linked to another account`);
    this.name = "CustomerLinkConflictError";
  }
}

function billingConflict(): Response {
  return NextResponse.json(
    {
      error: "billing_conflict",
      message:
        "This billing profile is already linked to another account. Contact support.",
    },
    { status: 409 }
  );
}

/** A stored customer id from the other Dodo mode (or a deleted customer). */
function isUnknownCustomer(err: unknown): boolean {
  const e = err as { status?: number; message?: string };
  return e?.status === 404 && /customer/i.test(e?.message ?? "");
}
