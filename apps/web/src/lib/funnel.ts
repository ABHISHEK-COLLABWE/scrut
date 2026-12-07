import { data } from "@scrut/db";

/**
 * First-party funnel tracking.
 *
 * No third-party analytics: the legal copy promises that, and a security
 * product should not ship a tracking script. Events are written server-side to
 * the app's own database, are append-only, and carry no PII — a name, an
 * optional owner id that already exists on the User row, a tiny props bag and a
 * timestamp.
 *
 * `trackFunnel` is deliberately fire-and-forget: a funnel write failing must
 * never fail the waitlist entry, checkout or scan it describes. Call sites do
 * not await it.
 */
export const FUNNEL_EVENTS = [
  "waitlist_joined",
  "scan_started",
  "scan_completed",
  "checkout_started",
  "subscription_active",
  "subscription_updated",
] as const;

export type FunnelEvent = (typeof FUNNEL_EVENTS)[number];

/**
 * Keep props cheap and non-identifying: short scalar values on an allowlisted
 * key shape. Anything else is dropped rather than stored.
 */
function cleanProps(
  props: Record<string, unknown> | undefined
): Record<string, string | number | boolean> | undefined {
  if (!props) return undefined;
  const clean: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(props)) {
    if (Object.keys(clean).length >= 8) break;
    if (!/^[a-z][a-z0-9_]{0,31}$/.test(key)) continue;
    if (typeof value === "string") clean[key] = value.slice(0, 64);
    else if (typeof value === "number" && Number.isFinite(value)) clean[key] = value;
    else if (typeof value === "boolean") clean[key] = value;
  }
  return Object.keys(clean).length ? clean : undefined;
}

export function trackFunnel(
  name: FunnelEvent,
  input: { ownerId?: string | null; props?: Record<string, unknown> } = {}
): void {
  try {
    // Optional read: unit tests (and any older deployment) may mock a db layer
    // without the funnel bucket. Telemetry must never break the caller.
    const bucket = (data as unknown as { funnel?: (typeof data)["funnel"] })
      .funnel;
    if (!bucket) return;
    void bucket
      .record({
        name,
        ownerId: input.ownerId ?? null,
        props: cleanProps(input.props),
      })
      .catch((err) => {
        // A measurement gap must not become a product error.
        console.warn("[funnel] event lost:", name, err);
      });
  } catch (err) {
    console.warn("[funnel] event lost:", name, err);
  }
}
