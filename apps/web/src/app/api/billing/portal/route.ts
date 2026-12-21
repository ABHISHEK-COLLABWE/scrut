import { NextResponse } from "next/server";
import { data } from "@scrut/db";
import { getOwnerId } from "@/lib/auth";
import { appUrl, billingClient } from "@/lib/billing";
import { arcjetGuard } from "@/lib/arcjet";
import { rateLimit, tooMany } from "@/lib/rate-limit";

export const runtime = "nodejs";

/**
 * Open Dodo's customer portal — cards, invoices, cancellation.
 *
 * The portal is keyed by the Dodo customer id the webhook wrote, never by an
 * id supplied in the request, so one account cannot open another's billing.
 *
 * Rate-limited per account (in-process) and at the edge (fleet-wide per IP).
 * No Pro or account-status gate here on purpose: a suspended or cancelled
 * customer must still be able to reach their invoices and cancel billing.
 */
export async function POST(req: Request) {
  const blocked = await arcjetGuard(req);
  if (blocked) return blocked;

  const ownerId = await getOwnerId();
  if (!ownerId) {
    return NextResponse.json(
      { error: "unauthorized", message: "Sign in to manage billing." },
      { status: 401 }
    );
  }

  const rl = rateLimit(`billing:portal:${ownerId}`, 10, 60_000);
  if (!rl.ok) {
    return tooMany(rl.retryAfterSec, "Too many billing portal requests. Try again in a minute.");
  }

  const client = billingClient();
  if (!client) {
    return NextResponse.json(
      { error: "billing_unavailable", message: "Payments are not configured." },
      { status: 503 }
    );
  }

  const user = await data.users.getByClerk(ownerId);
  if (!user?.dodoCustomerId) {
    return NextResponse.json(
      {
        error: "no_customer",
        message: "No billing account is linked to this profile yet.",
      },
      { status: 404 }
    );
  }

  try {
    const session = await client.customers.customerPortal.create(
      user.dodoCustomerId,
      { return_url: `${appUrl()}/dashboard` }
    );
    return NextResponse.json({ url: session.link });
  } catch (err) {
    console.error("[billing] portal failed", err);
    return NextResponse.json(
      { error: "portal_failed", message: "Could not open billing. Try again." },
      { status: 502 }
    );
  }
}
