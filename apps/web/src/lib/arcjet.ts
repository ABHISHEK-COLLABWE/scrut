/**
 * Arcjet client — edge protection for the app's own attack surface.
 *
 * One instance, per the SDK's recommendation (decisions are cached on it).
 * Three rules guard every route that uses the guard:
 *
 *  - shield: WAF/sqli/xss-class request inspection, LIVE.
 *  - detectBot: block all detected automated clients, LIVE. A scan endpoint
 *    is exactly what bots hammer; curl/python-requests et al get 403.
 *  - fixedWindow: 20 scans per IP per hour. The per-account free-trial limit
 *    already bounds one identity; this bounds an unaudited one.
 *
 * Without ARCJET_KEY the client is null and the guard is a no-op: the app
 * runs unprotected rather than broken, `/api/protection` reports
 * `enabled: false`, and the dashboard chip stays hidden.
 */
import arcjet, { detectBot, fixedWindow, shield, type ArcjetDecision } from "@arcjet/next";

export const ARCJET_KEY = process.env.ARCJET_KEY ?? "";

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
    rules: ["shield", "detect-bot", "rate-limit:20/1h"],
  };
}

/**
 * Map an Arcjet decision to the response the caller must return.
 *
 * Denied rate limits are 429 — a scheduling error, retryable. Every other
 * denial (shield, bots) is 403 without explanation of *why* the detector
 * fired — the detector's internals are not something a blocked client
 * benefits from learning.
 */
export function arcjetGuardResponse(decision: ArcjetDecision): Response {
  if (!decision.isDenied()) {
    return new Response("allowed", { status: 200 });
  }
  if (decision.reason.isRateLimit()) {
    return Response.json(
      { error: "Too many requests — slow down and try again shortly." },
      { status: 429 }
    );
  }
  return Response.json({ error: "Forbidden" }, { status: 403 });
}

/** Run the rules when configured; skip silently when not. */
export async function arcjetGuard(req: Request): Promise<Response | null> {
  if (!arcjetClient) return null;
  const decision = await arcjetClient.protect(req);
  if (decision.isDenied()) {
    console.warn(
      `[arcjet] denied: ${decision.reason.isRateLimit() ? "rate-limit" : decision.reason.isBot() ? "bot" : "shield"}`
    );
    return arcjetGuardResponse(decision);
  }
  return null;
}
