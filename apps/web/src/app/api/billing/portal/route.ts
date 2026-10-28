import { NextResponse } from "next/server";
import { prisma } from "@vibesec/db";
import { getOwnerId } from "@/lib/auth";
import { appUrl, billingClient } from "@/lib/billing";

export const runtime = "nodejs";

/**
 * Open Dodo's customer portal — cards, invoices, cancellation.
 *
 * The portal is keyed by the Dodo customer id the webhook wrote, never by an
 * id supplied in the request, so one account cannot open another's billing.
 */
export async function POST() {
  const ownerId = await getOwnerId();
  if (!ownerId) {
    return NextResponse.json(
      { error: "unauthorized", message: "Sign in to manage billing." },
      { status: 401 }
    );
  }

  const client = billingClient();
  if (!client) {
    return NextResponse.json(
      { error: "billing_unavailable", message: "Payments are not configured." },
      { status: 503 }
    );
  }

  const user = await prisma.user.findUnique({
    where: { clerkId: ownerId },
    select: { dodoCustomerId: true },
  });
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
