import { describe, it, expect, beforeEach, vi, afterEach } from "vitest";

/**
 * The Arcjet tier of the app's own protection.
 *
 * These tests exercise what is testable without an Arcjet account: the
 * disabled posture when no key is configured, the decision→response mapping
 * (429 for rate limits, unexplained 403 for everything else, fail-open with a
 * log on errors), and the wiring actually present on the guarded routes. Live
 * denial behaviour needs a real bot request against a keyed deployment — that
 * belongs to verification on the running server, not a unit test.
 */
import {
  arcjetStatus,
  arcjetDecisionResponse,
  logDryRunResults,
  spoofedBotDenied,
  BOT_ALLOW,
  PROMPT_INJECTION_MODE,
  SENSITIVE_INFO_TYPES,
  USER_SCANS_PER_HOUR,
  userScanBudgetRule,
  type ArcjetRuleStatus,
} from "../apps/web/src/lib/arcjet";

describe("arcjet posture", () => {
  it("reports disabled and empty rules without a key", () => {
    const status = arcjetStatus() as ArcjetRuleStatus;
    expect(status.enabled).toBe(false);
    expect(status.mode).toBeNull();
    expect(status.rules).toEqual([]);
  });

  it("never leaks a key through the status endpoint shape", () => {
    const json = JSON.stringify(arcjetStatus());
    expect(json).not.toMatch(/ajkey|key/i);
  });

  it("advertises the per-user window the guard actually enforces", () => {
    // The chip is a posture claim; keep it tied to the constant the rule uses.
    expect(USER_SCANS_PER_HOUR).toBe(10);
  });
});

type ReasonKind =
  | "rateLimit"
  | "bot"
  | "shield"
  | "sensitiveInfo"
  | "promptInjection"
  | "email"
  | "other";

function fakeDecision(
  kind: ReasonKind,
  denied: boolean,
  errored = false,
  results: unknown[] = []
): Parameters<typeof arcjetDecisionResponse>[0] {
  return {
    isDenied: () => denied,
    isErrored: () => errored,
    results,
    reason: {
      isRateLimit: () => kind === "rateLimit",
      isBot: () => kind === "bot",
      isShield: () => kind === "shield",
      isSensitiveInfo: () => kind === "sensitiveInfo",
      isPromptInjection: () => kind === "promptInjection",
      isEmail: () => kind === "email",
      toString: () => kind,
      message: `${kind} failed`,
    },
  } as unknown as Parameters<typeof arcjetDecisionResponse>[0];
}

describe("arcjet decision mapping", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("lets allowed decisions continue", () => {
    expect(arcjetDecisionResponse(fakeDecision("other", false), "edge")).toBeNull();
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("maps a rate-limit denial to retryable 429", () => {
    const res = arcjetDecisionResponse(fakeDecision("rateLimit", true), "edge");
    expect(res?.status).toBe(429);
  });

  it("maps bot denials to an unexplained 403", async () => {
    const res = arcjetDecisionResponse(fakeDecision("bot", true), "edge");
    expect(res?.status).toBe(403);
    // The detector's internals are not additions to a blocked client's
    // education; the body must not name the reason.
    expect(await res?.text()).not.toMatch(/bot|automated|detect/i);
  });

  it("maps shield denials to 403 as well", () => {
    expect(arcjetDecisionResponse(fakeDecision("shield", true), "user")?.status).toBe(403);
  });

  it("maps content denials to a 400 that names no detector internals", async () => {
    for (const kind of ["sensitiveInfo", "promptInjection"] as const) {
      const res = arcjetDecisionResponse(fakeDecision(kind, true), "edge");
      expect(res?.status).toBe(400);
      const body = await res?.text();
      // The flagged substring, entity type, or inference detail would be a
      // map of the detector; the client learns only that it was rejected.
      expect(body).not.toMatch(/sensitive|prompt|injection|card|phone/i);
    }
  });

  it("maps an email rejection to the visitor-facing validity message", async () => {
    const res = arcjetDecisionResponse(fakeDecision("email", true), "signup");
    expect(res?.status).toBe(400);
    const body = await res?.text();
    // The visitor typed the address; "what to fix" is fair game, but the
    // countermeasures that caught it (disposable, dead MX) are not.
    expect(body ?? "").toMatch(/Enter a valid email/);
    expect(body).not.toMatch(/disposable|MX|no_mx|invalid/i);
  });

  it("fails open on errors, but logs them", () => {
    // Fail-open is deliberate — an Arcjet outage must not take the endpoint
    // down — but it must never be silent, or a rule that never ran looks
    // exactly like one that ran and allowed.
    const res = arcjetDecisionResponse(fakeDecision("other", false, true), "edge");
    expect(res).toBeNull();
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining("failing open"));
  });
});

describe("route wiring", () => {
  async function routeBody(rel: string) {
    const src = await import("node:fs/promises").then((fs) =>
      fs.readFile(new URL(rel, import.meta.url), "utf8")
    );
    return src.slice(src.indexOf("export async function POST"));
  }

  it("guards the scan route before auth, and bounds the account after it", async () => {
    const post = await routeBody("../apps/web/src/app/api/scans/route.ts");
    const guardAt = post.indexOf("arcjetGuard(req)");
    const ownerIdAt = post.indexOf("getOwnerId()");
    const userGuardAt = post.indexOf("arcjetUserGuard(");
    expect(guardAt).toBeGreaterThan(-1);
    expect(ownerIdAt).toBeGreaterThan(guardAt);
    expect(userGuardAt).toBeGreaterThan(ownerIdAt);
  });

  it("guards the public waitlist write", async () => {
    const post = await routeBody("../apps/web/src/app/api/waitlist/route.ts");
    const guardAt = post.indexOf("arcjetGuard(req)");
    expect(guardAt).toBeGreaterThan(-1);
    // It must run before the database write, not as a cleanup pass after it.
    expect(post.indexOf("data.waitlist.upsert")).toBeGreaterThan(guardAt);
  });

  it("validates the waitlist email locally before the signup cloud rule sees it", async () => {
    const post = await routeBody("../apps/web/src/app/api/waitlist/route.ts");
    const signupAt = post.indexOf("arcjetSignupGuard(");
    expect(signupAt).toBeGreaterThan(-1);
    // Zod first (syntax), the traits guard second (deliverability) — both
    // ahead of the database write they would otherwise have to undo.
    expect(post.indexOf("safeParse")).toBeLessThan(signupAt);
    expect(post.indexOf("data.waitlist.upsert")).toBeGreaterThan(signupAt);
  });

  it("runs the content observers before a scan row or archive is stored", async () => {
    const post = await routeBody("../apps/web/src/app/api/scans/route.ts");
    const firstGuard = post.indexOf("arcjetContentGuard(req");
    expect(firstGuard).toBeGreaterThan(-1);
    // Both placements precede the writes they would otherwise have to undo.
    expect(post.indexOf("createScan(")).toBeGreaterThan(firstGuard);
    expect(post.indexOf("buildZip(")).toBeGreaterThan(firstGuard);
  });

  it("prices the account budget after the upload shape is known", async () => {
    const post = await routeBody("../apps/web/src/app/api/scans/route.ts");
    const userGuardAt = post.indexOf("arcjetUserGuard(");
    // The cost needs the parsed fields; a live URL target pays heavier.
    expect(post.indexOf("pastedUrl")).toBeLessThan(userGuardAt);
    expect(post.indexOf("URL_SCAN_TOKEN_COST")).toBeGreaterThan(userGuardAt);
  });
});

/**
 * The remaining DRY_RUN observer (sensitive info) can never deny, so without
 * the logging it would be pure theatre. Prompt injection is enforced live —
 * pinned by the posture test below and by the content-denial 400 mapping.
 */
describe("dry-run content observers", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function dryResult(ruleId: string, reason: Record<string, unknown>) {
    return { ruleId, state: "DRY_RUN", conclusion: "DENY", reason };
  }

  it("logs flagged sensitive-info entities without blocking the request", () => {
    const decision = fakeDecision("other", false, false, [
      dryResult("sensitive-info", {
        isSensitiveInfo: () => true,
        isPromptInjection: () => false,
        denied: [{ identifiedType: "CREDIT_CARD_NUMBER" }],
        allowed: [],
      }),
    ]);
    logDryRunResults(decision, "edge");
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining("dry-run sensitive-info: [CREDIT_CARD_NUMBER]")
    );
  });

  it("records prompt-injection attempts the same way", () => {
    const decision = fakeDecision("other", false, false, [
      dryResult("prompt-injection", {
        isSensitiveInfo: () => false,
        isPromptInjection: () => true,
        injectionDetected: true,
      }),
    ]);
    logDryRunResults(decision, "edge");
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining("prompt-injection: attempt detected")
    );
  });

  it("stays silent for running/cached LIVE rules — their denials log as decisions", () => {
    const decision = fakeDecision("other", false, false, [
      { ruleId: "bot", state: "RUN", conclusion: "ALLOW", reason: {} },
      { ruleId: "window", state: "CACHED", conclusion: "ALLOW", reason: {} },
    ]);
    logDryRunResults(decision, "edge");
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("keeps the deny list to entities the default detector actually supports", () => {
    // Types beyond the four WASM-backed ones need an alternative backend and
    // would quietly never fire; EMAIL/IP are noise inside scanned source.
    expect(SENSITIVE_INFO_TYPES).toEqual(["PHONE_NUMBER", "CREDIT_CARD_NUMBER"]);
  });
});

describe("posture with a key configured", () => {
  it("reports the built rules, including both content observers", async () => {
    vi.resetModules();
    vi.stubEnv("ARCJET_KEY", "ajkey_unit_test");
    try {
      const keyed = await import("../apps/web/src/lib/arcjet");
      const status = keyed.arcjetStatus();
      expect(status.enabled).toBe(true);
      expect(status.mode).toBe("LIVE");
      expect(status.rules).toContain("sensitive-info (dry-run)");
      expect(status.rules).toContain("prompt-injection (live)");
      expect(status.rules).toContain("signup form (email, bots, 5/10m)");
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("prompt injection posture", () => {
  it("is enforced live, matching the posture the chip advertises", () => {
    // The chip must not advertise more or less protection than the rule
    // value; keep the two tied to one constant.
    expect(PROMPT_INJECTION_MODE).toBe("LIVE");
  });
});

/**
 * The detectBot rule classifies; verification is the second line from
 * @arcjet/inspect — a client claiming a crawler identity it cannot prove is
 * denied even when the rule's own conclusion was ALLOW.
 */
describe("bot policy", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function botResult(spoofed: boolean, state = "RUN") {
    return {
      ruleId: "bot",
      state,
      conclusion: "ALLOW",
      reason: {
        isBot: () => true,
        isSpoofed: () => spoofed,
        isVerified: () => !spoofed,
      },
    };
  }

  it("denies a spoofed crawler identity with an unexplained 403", async () => {
    const decision = fakeDecision("other", false, false, [botResult(true)]);
    const res = spoofedBotDenied(decision);
    expect(res?.status).toBe(403);
    // Same doctrine as every other denial: no reason leaks into the body.
    expect(await res?.text()).not.toMatch(/spoof|bot|verif/i);
  });

  it("continues for a verified crawler claim", () => {
    const decision = fakeDecision("other", false, false, [botResult(false)]);
    expect(spoofedBotDenied(decision)).toBeNull();
    expect(console.warn).not.toHaveBeenCalled();
  });

  it("continues while the bot rule itself is only a dry-run", () => {
    const decision = fakeDecision("other", false, false, [botResult(true, "DRY_RUN")]);
    expect(spoofedBotDenied(decision)).toBeNull();
  });

  it("keeps the guarded write routes closed to every bot category", () => {
    // The snippet's expansions (SEARCH_ENGINE / MONITOR / PREVIEW) stay
    // commented out until a guarded write has a legitimate automated client.
    expect(BOT_ALLOW).toEqual([]);
  });
});

/**
 * The per-account cap is decided in Arcjet's cloud, and every number a
 * rate-limit rule carries crosses the wire as a protobuf uint32. The SDK's
 * own validation only checks "is a number": a fractional refillRate
 * constructs cleanly, then aborts every remote decision with
 * `invalid uint32` — which the routes treat as fail-open, so the cap
 * silently vanishes from prod and each request logs
 * `[arcjet] user rules errored, failing open`.
 *
 * Nothing here mocks a SDK boundary: the rule is the real object the client
 * submits, converted by the real @arcjet/protocol converter and encoded by
 * the real @bufbuild/protobuf writer — the exact gate a remote decide()
 * crosses, and the exact line a bad config throws.
 */
describe("user scan budget — the rule's wire encoding", () => {
  it("refill_rate and interval encode as uint32; the refills still restore 10 scans per hour", async () => {
    const [{ toBinary }, { RuleSchema }, { ArcjetRuleToProtocol }] =
      await Promise.all([
        import("@bufbuild/protobuf"),
        import("@arcjet/protocol/proto/decide/v1alpha1/decide_pb.js"),
        import("@arcjet/protocol/convert"),
      ]);

    // The budget amount itself: capacity is the 10/hour ceiling the chip
    // advertises, and the refills restore exactly that much per hour.
    const rule = userScanBudgetRule[0];
    expect(rule.capacity).toBe(USER_SCANS_PER_HOUR);
    const tokensPerHour = (rule.refillRate * 3600) / rule.interval;
    expect(tokensPerHour).toBe(USER_SCANS_PER_HOUR);

    // Encoding is the gate prod tripped: a fractional refillRate errored
    // here on every remote decide(), which the guards fail open on — with
    // this throw, the whole per-account cap disappears from the fleet.
    const wireRule = ArcjetRuleToProtocol(rule);
    expect(() => toBinary(RuleSchema, wireRule)).not.toThrow();
  });
});
