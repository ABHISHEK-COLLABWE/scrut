import { getOwnerId } from "@/lib/auth";
import { arcjetStatus } from "@/lib/arcjet";
import { turnstileStatus } from "@/lib/turnstile";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Protection posture, for the dashboard chip.
 *
 * Public data only: whether the edge rules run, their mode, and their names.
 * No keys, no request-scoped detail — this is a status light, not an audit
 * log. Personalized (signed-in context) so the answer must not be cached
 * between here and the browser.
 */
export async function GET() {
  const ownerId = await getOwnerId();
  const status = arcjetStatus();

  return new Response(
    JSON.stringify({
      ...status,
      turnstile: turnstileStatus(),
      ownerId: ownerId ? "linked" : "anonymous",
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      },
    }
  );
}
