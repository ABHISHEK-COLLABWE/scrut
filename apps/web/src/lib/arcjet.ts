/**
 * Arcjet client — edge protection for the app's own attack surface.
 *
 * One instance per rule set, per the SDK's recommendation (decisions are cached
 * on it). The edge client guards every route that uses the guard:
 *
 *  - shield: WAF/sqli/xss-class request inspection, LIVE.
 *  - detectBot: block all detected automated clients, LIVE. A scan endpoint
 *    is exactly what bots hammer; curl/python-requests et al get 403.
 *  - fixedWindow: 20 scans per IP per hour. The per-account free-trial limit
 *    already bounds one identity; this bounds an unaudited one.
 *
 * The user client runs after sign-in and adds a second, durable cap keyed on
 * the authenticated account. The in-memory limiter in `rate-limit.ts` is
 * per-instance — cold starts reset it and instances do not share it — so this
 * is the only limit that actually bounds one account across the fleet.
 *
 * Without ARCJET_KEY both clients are null and the guards are no-ops: the app
 * runs unprotected rather than broken, `/api/protection` reports
 * `enabled: false`, and the dashboard chip stays hidden.
 */
import arcjet, {
  detectBot,
  fixedWindow,
  shield,
  slidingWindow,
  type ArcjetDecision,
} from "@arcjet/next";

export const ARCJET_KEY = process.env.ARCJET_KEY ?? "";

/** Scans one signed-in account may start per hour, fleet-wide. */
export const USER_SCANS_PER_HOUR = 10;

export const arcjetClient = ARCJET_KEY
  ? arcjet({
      key: ARCJET_KEY,
      rules: [
        shield({ mode: "LIVE" }),
        detectBot({ mode: "LIVE", allow: [] }),
        fixedWindow({ mode: "LIVE", window: "1h", max: 20 }),
      ],
    })
  : null;

/**
 * Deliberately a sibling of `arcjetClient`, not a `withRule()` clone: a clone
 * inherits the parent's rules, so the IP window would be charged a second time
 * for the same request. Disjoint rule sets must not share a client.
 */
export const arcjetUserClient = ARCJET_KEY
  ? arcjet({
      key: ARCJET_KEY,
      rules: [
        slidingWindow({
          mode: "LIVE",
          characteristics: ["userId"],
          interval: "1h",
          max: USER_SCANS_PER_HOUR,
        }),
      ],
    })
  : null;

export interface ArcjetRuleStatus {
  enabled: boolean;
  mode: string | null;
  rules: string[];
}

/** What `/api/protection` serves — no secrets, just the posture. */
export function arcjetStatus(): ArcjetRuleStatus {
  if (!arcjetClient) return { enabled: false, mode: null, rules: [] };
  return {
    enabled: true,
    mode: "LIVE",
    rules: ["shield", "detect-bot", "20/1h per IP", `${USER_SCANS_PER_HOUR}/1h per user`],
  };
}

/**
 * Map a decision to the response the caller must return, or null to continue.
 *
 * Denied rate limits are 429 — a scheduling error, retryable. Every other
 * denial (shield, bots) is 403 without explanation of *why* the detector
 * fired — the detector's internals are not something a blocked client
 * benefits from learning.
 *
 * `isErrored()` is logged and allowed: the SDK fails open by design, so a bad
 * key or an Arcjet outage must not take the endpoint down. Silence is the
 * problem, not the fail-open — without this line a rule that never ran is
 * indistinguishable from one that ran and allowed.
 */
export function arcjetDecisionResponse(
  decision: ArcjetDecision,
  scope: string
): Response | null {
  if (decision.isErrored()) {
    console.warn(`[arcjet] ${scope} rules errored, failing open: ${decision.reason.message}`);
    return null;
  }
  if (!decision.isDenied()) return null;
  if (decision.reason.isRateLimit()) {
    console.warn(`[arcjet] ${scope} rate limit denied`);
    return Response.json(
      { error: "Too many requests — slow down and try again shortly." },
      { status: 429 }
    );
  }
  console.warn(`[arcjet] ${scope} denied: ${decision.reason.isBot() ? "bot" : "shield"}`);
  return Response.json({ error: "Forbidden" }, { status: 403 });
}

/** Run the edge rules when configured; skip silently when not. */
export async function arcjetGuard(req: Request): Promise<Response | null> {
  if (!arcjetClient) return null;
  return arcjetDecisionResponse(await arcjetClient.protect(req), "edge");
}

/**
 * Per-account cap. Needs the authenticated id, so it runs after `getOwnerId()`
 * — a signed-in user on a shared IP is bounded by their own budget, not their
 * neighbours'.
 */
export async function arcjetUserGuard(req: Request, userId: string): Promise<Response | null> {
  if (!arcjetUserClient) return null;
  return arcjetDecisionResponse(await arcjetUserClient.protect(req, { userId }), "user");
}
