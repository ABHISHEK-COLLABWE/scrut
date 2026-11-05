/**
 * Arcjet clients — edge protection for the app's own attack surface.
 *
 * One instance per rule set, per the SDK's recommendation (decisions are
 * cached on it). Disjoint rule sets must not share a client either way: a
 * `withRule()` clone inherits the parent's rules, so a window rule would be
 * charged a second time for the same request.
 *
 *  - `arcjetClient` — blocking edge rules shared by every guarded route, all
 *    on one protect() call, no extra round trip per rule:
 *      - shield: WAF/sqli/xss-class request inspection, LIVE.
 *      - detectBot: block all detected automated clients, LIVE. A scan
 *        endpoint is exactly what bots hammer; curl/python-requests get 403.
 *      - fixedWindow: 20 requests per IP per hour. The per-account free-trial
 *        limit already bounds one identity; this bounds an unaudited one.
 *
 *  - `arcjetContentClient` — DRY_RUN content observers for the scan payload,
 *    the only body that is forwarded into a third-party model panel:
 *      - sensitiveInfo: flags a curated deny list (card numbers, phone
 *        numbers) in the payload without blocking. Scanned code legitimately
 *        carries secret-shaped strings, so LIVE here would block the
 *        product's own job; what the flags buy is telemetry about how often
 *        real credentials ride along to the analyst models. EMAIL/IP stay
 *        off the list — they appear far too often inside scanned source to
 *        be signal. Going LIVE is a one-word change once the flag rate is
 *        known.
 *      - detectPromptInjection: LIVE (see PROMPT_INJECTION_MODE). It watches
 *        exactly the prompt the analyst panel will consume, so "ignore
 *        previous instructions"-class text is treated as an attack on the
 *        app's own model loop and denied at the boundary — before a scan
 *        row is stored, let alone forwarded to third-party models. The
 *        Adversarial-corpus false positive is accepted product trade-off:
 *        the flip is the single mode constant above.
 *    Both rules analyze the text the route hands us — the traits API. The
 *    SDK makes `detectPromptInjectionMessage` a REQUIRED protect() property
 *    once the rule is registered, which is the point: prompt injection is
 *    detected on the prompt you are about to send, not a guessed body.
 *
 *  - `arcjetUserClient` — the durable per-account cap, keying slidingWindow
 *    on the authenticated id. The in-memory limiter in `rate-limit.ts` is
 *    per-instance — cold starts reset it and instances do not share it — so
 *    this is the only limit that actually bounds one account across the
 *    fleet.
 *
 * Without ARCJET_KEY all clients are null and the guards are no-ops: the app
 * runs unprotected rather than broken, `/api/protection` reports
 * `enabled: false`, and the dashboard chip stays hidden.
 */
import { isSpoofedBot } from "@arcjet/inspect";
import arcjet, {
  type ArcjetBotCategory,
  type ArcjetWellKnownBot,
  detectBot,
  detectPromptInjection,
  fixedWindow,
  protectSignup,
  sensitiveInfo,
  shield,
  tokenBucket,
  type ArcjetDecision,
} from "@arcjet/next";

export const ARCJET_KEY = process.env.ARCJET_KEY ?? "";

/** Scans one signed-in account may start per hour, fleet-wide. */
export const USER_SCANS_PER_HOUR = 10;

/**
 * The bucket's unit-price for a live-URL target: it runs an attack loop that
 * probes a real host for the whole function lifetime (up to 110s of AI work
 * vs 45s for an archive scan), so it drains the same budget twice as fast.
 */
export const URL_SCAN_TOKEN_COST = 2;

/**
 * Address categories the signup guard refuses outright (Arcjet checks
 * deliverability, which syntax validation cannot: a disposable domain will
 * parse fine). INVALID is kept in the deny list anyway — when zod passes a
 * syntactically odd address before the cloud rule sees it, the cloud layer
 * still refuses.
 */
export const SIGNUP_EMAIL_DENY =
  ["DISPOSABLE", "INVALID", "NO_MX_RECORDS"] as const;

/** The signup window: submissions per IP counted by Arcjet, fleet-wide. */
export const SIGNUP_IP_WINDOW = "10m";
export const SIGNUP_IP_MAX = 5;

/**
 * Entities the default in-process detector actually understands: anything
 * beyond EMAIL/PHONE_NUMBER/IP_ADDRESS/CREDIT_CARD_NUMBER needs an
 * alternative detection backend and would quietly never fire. Of those four,
 * EMAIL and IP_ADDRESS are ubiquitous inside scanned source code — flags on
 * them would be noise, not signal.
 */
export const SENSITIVE_INFO_TYPES =
  ["PHONE_NUMBER", "CREDIT_CARD_NUMBER"] as const;

/**
 * Cap on the text one content-guard call analyzes — full-code analysis
 * belongs to the pipeline that already extracts and reads it all.
 */
export const PROMPT_ANALYSIS_LIMIT = 48_000;

/**
 * Prompt injection is enforced, not just observed — a product call, not an
 * SDK default. The rule reads exactly what the analyst panel will read (the
 * traits message), so injection-shaped text reaching the model loop is
 * 400-rejected before a scan row or storage write happens. Known cost, on
 * purpose: a corpus that simulates injection as its subject matter gets
 * rejected with it.
 */
export const PROMPT_INJECTION_MODE = "LIVE" as const;

/**
 * Bots let through the detectBot rule on the guarded routes — the scan POST
 * and the waitlist signup.
 *
 * Deliberately empty today: both guarded surfaces are writes, and no
 * crawler, uptime monitor or link-preview client has business calling them.
 * The category names match Arcjet's bot list if that ever changes:
 *   - "CATEGORY:SEARCH_ENGINE" — Google, Bing, ...
 *   - "CATEGORY:MONITOR" — uptime monitoring services
 *   - "CATEGORY:PREVIEW" — link previews such as Slack, Discord
 * (The public pages these clients would legitimately want are not behind
 * this guard; the middleware stays Arcjet-free by design.)
 */
export const BOT_ALLOW: Array<ArcjetWellKnownBot | ArcjetBotCategory> = [];

export const arcjetClient = ARCJET_KEY
  ? arcjet({
      key: ARCJET_KEY,
      rules: [
        shield({ mode: "LIVE" }),
        detectBot({ mode: "LIVE", allow: [...BOT_ALLOW] }),
        fixedWindow({ mode: "LIVE", window: "1h", max: 20 }),
      ],
    })
  : null;

export const arcjetContentClient = ARCJET_KEY
  ? arcjet({
      key: ARCJET_KEY,
      rules: [
        sensitiveInfo({
          mode: "DRY_RUN",
          deny: [...SENSITIVE_INFO_TYPES],
        }),
        detectPromptInjection({ mode: PROMPT_INJECTION_MODE }),
      ],
    })
  : null;

/**
 * Signup-form protection for the waitlist (signing up itself is
 * Clerk-hosted, which this app cannot wrap). The composed recommendation:
 * email validation, its own bot judgment, and its own IP window — five
 * submissions per ten minutes, accounting shared fleet-wide instead of the
 * per-instance memory `rate-limit.ts` can offer. The email is a protect()
 * trait, so the guard must run after the route's zod schema accepted the
 * shape: only well-formed text reaches the cloud validator.
 */
export const arcjetSignupClient = ARCJET_KEY
  ? arcjet({
      key: ARCJET_KEY,
      rules: [
        protectSignup({
          email: { mode: "LIVE", deny: [...SIGNUP_EMAIL_DENY] },
          bots: { mode: "LIVE", allow: [] },
          rateLimit: {
            mode: "LIVE",
            interval: SIGNUP_IP_WINDOW,
            max: SIGNUP_IP_MAX,
          },
        }),
      ],
    })
  : null;

/**
 * The per-account cap, as the Arcjet rule it enforces. Semantics: capacity
 * tokens may be spent at once; refillRate tokens restore per interval.
 * Exported (and kept as a single object the client below consumes) so the
 * config is a first-class, testable unit — encoding a rule for the wire is
 * where Arcjet's real validation happens, and it must stay assertable.
 */
export const userScanBudgetRule = tokenBucket({
  mode: "LIVE",
  characteristics: ["userId"],
  // Same 10/hour budget the sliding window bounded, now cost-aware:
  // capacity 10 spends in one burst, then refills one scan every 6
  // minutes (10 tokens per 60 minutes), so the cap curve differs only in
  // the shape of the wait, never in the amount.
  //
  // Every number a rate-limit rule exchanges with Arcjet's cloud is a
  // protobuf uint32. The SDK validates only "is a number" at construction —
  // a fractional refillRate built clean and then errored every remote
  // decision in prod (`invalid uint32: 0.1666…`), failing the guards open
  // and silently striking the whole per-account cap from the fleet. Keep
  // all three values integers, and pick an interval that divides the hour
  // so the budget stays exactly 10/hour.
  capacity: USER_SCANS_PER_HOUR,
  refillRate: 1, // one token per interval
  interval: "6m", // ten 6-minute intervals an hour × 1 token = 10/hour
});

export const arcjetUserClient = ARCJET_KEY
  ? arcjet({
      key: ARCJET_KEY,
      rules: [userScanBudgetRule],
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
    rules: [
      "shield",
      "detect-bot",
      "prompt-injection (live)",
      "sensitive-info (dry-run)",
      "20/1h per IP",
      `${USER_SCANS_PER_HOUR}/1h per user (token bucket; URL scans cost ${URL_SCAN_TOKEN_COST})`,
      `signup form (email, bots, ${SIGNUP_IP_MAX}/${SIGNUP_IP_WINDOW})`,
    ],
  };
}

/**
 * DRY_RUN rules can never deny, so their signals would vanish silently
 * without this. Every dry-run result is surfaced as a warning, keeping the
 * promise the rules' comments make: we measured the flag rate before going
 * live. RUNNING/LIVE results are skipped — LIVE denials are already logged
 * as decisions below.
 */
export function logDryRunResults(decision: ArcjetDecision, scope: string): void {
  for (const result of decision.results) {
    if (result.state !== "DRY_RUN") continue;
    const reason = result.reason;
    if (reason.isSensitiveInfo()) {
      const types = reason.denied.map((e) => e.identifiedType).join(", ");
      console.warn(`[arcjet] ${scope} dry-run sensitive-info: [${types}]`);
    } else if (reason.isPromptInjection()) {
      console.warn(
        `[arcjet] ${scope} dry-run prompt-injection: ${
          reason.injectionDetected ? "attempt detected" : "none"
        }`
      );
    } else {
      console.warn(`[arcjet] ${scope} dry-run flag from ${result.ruleId}`);
    }
  }
}

/**
 * Map a decision to the response the caller must return, or null to continue.
 *
 * Denied rate limits are 429 — a scheduling error, retryable. Content denials
 * (sensitive info, prompt injection) are 400 — the payload is the problem,
 * not the client. Every other denial (shield, bots) is 403 without
 * explanation of *why* the detector fired — the detector's internals are not
 * something a blocked client benefits from learning.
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
  if (decision.reason.isEmail()) {
    // An email verdict is the visitor's own input failing a check they can
    // fix — say exactly what the schema says upstream ("Enter a valid
    // email."), but nothing about HOW we know (disposable? dead MX?).
    console.warn(`[arcjet] ${scope} email rejected`);
    return Response.json({ error: "Enter a valid email." }, { status: 400 });
  }
  if (
    decision.reason.isSensitiveInfo() ||
    decision.reason.isPromptInjection()
  ) {
    // Name the rule, never what it saw: the flagged substring or a verdict
    // on the payload's actual content is a map of our detector, gratis.
    const kind = decision.reason.isSensitiveInfo() ? "sensitive-info" : "prompt-injection";
    console.warn(`[arcjet] ${scope} content rule denied: ${kind}`);
    return Response.json({ error: "Request rejected" }, { status: 400 });
  }
  console.warn(`[arcjet] ${scope} denied: ${decision.reason.isBot() ? "bot" : "shield"}`);
  return Response.json({ error: "Forbidden" }, { status: 403 });
}

/**
 * Second line of bot protection: verification, not just classification.
 *
 * A client can CLAIM a crawler identity ("Googlebot"); with the IP data a
 * paid plan provides, results of the LIVE bot rule carry `verified`/`spoofed`
 * verdicts. A spoofed claim denies here even when the rule's own conclusion
 * allowed the request. `isSpoofedBot` returns undefined for non-bot or
 * DRY_RUN results, so `.some()` stays false without a bot rule in scope.
 */
export function spoofedBotDenied(decision: ArcjetDecision): Response | null {
  if (decision.results.some(isSpoofedBot)) {
    console.warn("[arcjet] edge bot identity spoofed");
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }
  return null;
}

/** Run the edge rules when configured; skip silently when not. */
export async function arcjetGuard(req: Request): Promise<Response | null> {
  if (!arcjetClient) return null;
  const decision = await arcjetClient.protect(req);
  const spoofed = spoofedBotDenied(decision);
  if (spoofed) return spoofed;
  return arcjetDecisionResponse(decision, "edge");
}

/**
 * The content observers, on the prompt-holding text the caller already has.
 *
 * An empty text (a .zip upload — the archive is binary and gets its own
 * pipeline analysis) skips the cloud call instead of sending a no-op.
 */
export async function arcjetContentGuard(
  _req: Request,
  promptText: string
): Promise<Response | null> {
  if (!arcjetContentClient) return null;
  const message = promptText.slice(0, PROMPT_ANALYSIS_LIMIT);
  if (!message.trim()) return null;
  const decision = await arcjetContentClient.protect(_req, {
    sensitiveInfoValue: message,
    detectPromptInjectionMessage: message,
  });
  logDryRunResults(decision, "content");
  return arcjetDecisionResponse(decision, "content");
}

/**
 * Signup-form protection on the waitlist. Needs the validated email — the
 * SDK makes it a required protect() property — so the route calls it after
 * zod accepted the shape.
 */
export async function arcjetSignupGuard(
  req: Request,
  email: string
): Promise<Response | null> {
  if (!arcjetSignupClient) return null;
  const decision = await arcjetSignupClient.protect(req, { email });
  const spoofed = spoofedBotDenied(decision);
  if (spoofed) return spoofed;
  return arcjetDecisionResponse(decision, "signup");
}

/**
 * Per-account cap. Needs the authenticated id, so it runs after `getOwnerId()`
 * — a signed-in user on a shared IP is bounded by their own budget, not their
 * neighbours'. `requested` is the bucket cost of this particular request; a
 * scan route passes a heavier price for a live-URL target.
 */
export async function arcjetUserGuard(
  req: Request,
  userId: string,
  options?: { requested?: number }
): Promise<Response | null> {
  if (!arcjetUserClient) return null;
  return arcjetDecisionResponse(
    await arcjetUserClient.protect(req, { userId, requested: options?.requested ?? 1 }),
    "user"
  );
}
