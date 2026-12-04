import { z } from "zod";
import type { AnalystEvent } from "./interface.js";

/**
 * The AI transport is any OpenAI-compatible API, and a deployment may name two
 * of them: the PRIMARY gateway every call is served from while it is healthy
 * (the Gnani key, when one is configured), and the LEGACY gateway traffic
 * rolls onto when the primary is rate limited or otherwise unusable. Groq is
 * the default legacy target: it exposes `GET /openai/v1/models` and
 * `POST /openai/v1/chat/completions` at a public host, so a deployment needs
 * no relay.
 *
 *   primary envs:  AI_GNANI_BASE_URL / AI_API_KEY_GNANI / AI_GNANI_MODEL(_<ROLE>)
 *   legacy envs:   AI_BASE_URL / AI_API_KEY / AI_MODEL(_<ROLE>)
 *
 * With no primary configured the legacy envs keep their whole existing
 * meaning, so a one-provider deployment behaves exactly as before the legs
 * existed.
 */
const DEFAULT_BASE_URL = "https://api.groq.com/openai/v1";

/**
 * Providers whose API root is not `<origin>/v1`.
 *
 * Appending `/v1` to a bare origin is right for Groq and every other
 * OpenAI-compatible host, but OpenRouter mounts its API under `/api`, so the
 * origin form would normalise to `https://openrouter.ai/v1` — a 404 that reads
 * like a dead key. Pasting the origin is the common case, so it has to work.
 */
const API_ROOT_BY_HOST: Record<string, string> = {
  "openrouter.ai": "/api/v1",
};

/**
 * Normalise a configured base to `<origin>/v1`, accepting either form, so an
 * operator pasting the origin does not get `/v1/v1/chat/completions`. Empty
 * input stays empty, so callers can chain `gnani || legacy || default`.
 *
 * The host map above covers providers whose root is not `/v1`; it applies only
 * to an origin-only value, so `https://openrouter.ai/api` still lands on
 * `…/api/v1` rather than `…/api/api/v1`.
 */
function normalizeBaseUrl(raw: string): string {
  const trimmed = raw.replace(/\/+$/, "");
  if (!trimmed) return "";
  if (/\/v\d+$/i.test(trimmed)) return trimmed;
  try {
    const url = new URL(trimmed);
    const root = API_ROOT_BY_HOST[url.hostname.toLowerCase()];
    if (root && (url.pathname === "" || url.pathname === "/")) {
      return `${url.origin}${root}`;
    }
  } catch {
    // Not an absolute URL — fall through to the generic suffix.
  }
  return `${trimmed}/v1`;
}

/** The primary gateway's normalized base — empty when no Gnani env is set. */
export function gnaniBaseUrl(): string {
  return normalizeBaseUrl((process.env.AI_GNANI_BASE_URL ?? "").trim());
}

export function gnaniApiKey(): string {
  return (process.env.AI_API_KEY_GNANI ?? "").trim();
}

/**
 * The primary leg's base: the Gnani gateway when configured, else the legacy
 * base (defaulting to the public Groq host).
 */
export function providerBaseUrl(): string {
  return (
    gnaniBaseUrl() ||
    normalizeBaseUrl((process.env.AI_BASE_URL ?? "").trim()) ||
    DEFAULT_BASE_URL
  );
}

/** The primary leg's key: the Gnani key when configured, else the legacy key. */
export function providerApiKey(): string {
  // Key and origin travel together: without AI_GNANI_BASE_URL the primary is
  // the legacy gateway, so the legacy key must be used — sending a Gnani key
  // to a Groq host would 401 every call. A key configured without its base
  // engages nothing rather than misrouting traffic.
  if (!gnaniBaseUrl()) return (process.env.AI_API_KEY ?? "").trim();
  return gnaniApiKey() || (process.env.AI_API_KEY ?? "").trim();
}

/** True when the analyst should run against a model gateway instead of heuristics. */
export function providerConfigured(): boolean {
  return Boolean(providerApiKey());
}

/**
 * Preferred ids tried in order when nothing is configured and discovery fails.
 *
 * Deliberately empty. The provider's roster is fetched live (`GET /v1/models`),
 * and hosted catalogs add and retire ids without notice, so an id written down
 * here could only be a guess — and a guessed first entry burns one attempt of
 * every call. Discovery is the source of truth; `AI_MODEL` is the operator's
 * explicit pin. A missing pin plus an unreachable roster fails with an
 * actionable message rather than a dead model id.
 */
export const DEFAULT_MODEL_CHAIN: string[] = [];

/**
 * The subset of a gateway / OpenAI catalogue entry this project reads. The
 * fields beyond `id` are optional because hosted rosters (Groq, for one)
 * advertise ids without pricing, benchmark and modality metadata.
 */
export interface ModelListing {
  id: string;
  name?: string;
  object?: string;
  owned_by?: string;
  created?: number;
  context_length?: number;
  expiration_date?: string | null;
  architecture?: {
    modality?: string;
    input_modalities?: string[];
    output_modalities?: string[];
  };
  pricing?: { prompt?: string; completion?: string };
  supported_parameters?: string[];
  benchmarks?: {
    artificial_analysis?: {
      coding_index?: number | null;
      intelligence_index?: number | null;
    };
  };
}

/**
 * Which prompt is being run. Each role can be pointed at its own chain, which
 * matters for quality: the blue team refuting the red team's own output is
 * strictly weaker if it is the same weights, because it re-derives the same
 * blind spots. Pointing `AI_MODEL_BT` at a different family is the cheapest
 * accuracy win available here.
 */
/**
 * The app-guide chatbot ("Ask Scrut") is a fifth role. Its pin lives in the
 * same per-role family as the analyst's (`AI_MODEL_GUIDE`), so an operator
 * pinning the guide's model writes one env var and gets exactly that model —
 * the same precedence shape recon/rt/bt/judge all have.
 */
export type Role = "recon" | "rt" | "bt" | "judge" | "guide";

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    /** One line per model attempted, so the failure is diagnosable from the transcript. */
    readonly detail: string[] = []
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

// ---------------------------------------------------------------------------
// Model chain resolution
// ---------------------------------------------------------------------------

/**
 * Builds a resolver so callers ask for a role and get an ordered chain.
 * Precedence: per-role env > explicit override > AI_MODEL > defaults.
 * This is the LEGACY leg's resolver — it reads the generic pin family that a
 * one-provider deployment has always used.
 */
export function makeChainResolver(override?: string): (role: Role) => string[] {
  return (role: Role) => {
    const perRole = process.env[`AI_MODEL_${role.toUpperCase()}`];
    for (const raw of [perRole, override, process.env.AI_MODEL]) {
      const ids = (raw ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (ids.length) return ids;
    }
    return DEFAULT_MODEL_CHAIN;
  };
}

/**
 * The primary leg's resolver — same precedence shape, but reading the Gnani
 * pin family. An operator's `AI_MODEL` pins hold ids a different provider
 * serves, so they must not leak onto this leg: `AI_GNANI_MODEL(_<ROLE>)` is
 * the primary's pin, `AI_MODEL(_<ROLE>)` stays the legacy leg's pin.
 */
export function makeGnaniResolver(override?: string): (role: Role) => string[] {
  return (role: Role) => {
    const perRole = process.env[`AI_GNANI_MODEL_${role.toUpperCase()}`];
    for (const raw of [perRole, override, process.env.AI_GNANI_MODEL]) {
      const ids = (raw ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (ids.length) return ids;
    }
    return DEFAULT_MODEL_CHAIN;
  };
}

/**
 * The model list a role should run with, resolved at call time.
 *
 * The gateway's roster is the free-lane upstream's roster: it changes as models
 * are added and retired, and a static chain cannot keep up. Discovery returns a
 * ranked pool, usually double digits, so a rate-limit storm burns a handful of
 * entries and the call still lands. Any explicit env pin still wins — an
 * operator who names models gets exactly those.
 */
export async function resolveChain(
  role: Role,
  override?: string,
  signal?: AbortSignal
): Promise<string[]> {
  // The primary is the Gnani gateway when it is configured: its pin family
  // first, then its own roster. The legacy pins are deliberately not
  // consulted here — they describe the fallback gateway.
  if (gnaniBaseUrl()) {
    const pinned = makeGnaniResolver(override)(role);
    if (pinned.length) return pinned;
    const { resolveModelPool } = await import("./models.js");
    return resolveModelPool({
      signal,
      baseUrl: gnaniBaseUrl(),
      apiKey: gnaniApiKey(),
      pinEnv: "AI_GNANI_MODEL",
    });
  }
  const resolver = makeChainResolver(override);
  const pinned = resolver(role);
  if (pinned.length) return pinned;
  const { resolveModelPool } = await import("./models.js");
  return resolveModelPool({ signal });
}

// ---------------------------------------------------------------------------
// Cooldowns
// ---------------------------------------------------------------------------

/**
 * A scan makes ~11 model calls. Without this, one dead id costs 11 pointless
 * round trips before the fallback is reached, which on a serverless function
 * with a wall-clock budget is the difference between a report and a timeout.
 * Cooldowns are per-process and therefore per-instance; that is fine, it only
 * needs to outlive a single scan.
 */
const cooldownUntil = new Map<string, number>();
const COOLDOWN_GONE = 24 * 60 * 60 * 1000; // removed from the roster
const COOLDOWN_NO_CREDIT = 10 * 60 * 1000;
/**
 * Rate-limited entries sit out the rest of this scan, not a fixed clock: a
 * next call is minutes away and the quota will not have refilled, so retrying
 * the same id would just burn the next call's seconds too.
 */
const COOLDOWN_RATE_LIMIT = 5 * 60 * 1000;
const COOLDOWN_TRANSIENT = 15 * 1000;
/** A rejected key cannot fix itself sooner; long enough to stop 401 storms. */
const COOLDOWN_AUTH = 10 * 60 * 1000;

/**
 * Thinking levels a model refused, cheapest first. The gateway forwards
 * `reasoning_effort` verbatim and validates it against the model's own rung
 * set, so the first request can answer 400: Groq's gpt-oss accepts only
 * `low|medium|high`, while qwen accepts `none`. Each 400 names the rungs it
 * honours, so the ladder advances to the next allowed, cheaper level and only
 * omits the field once none is left — omitting lets the model apply its
 * default, which for a hybrid reasoner can be the whole budget. Discovered per
 * process: the first call pays the 400s, then every later call sends the rung
 * that works. Cleared with the cooldown map by the test hook below.
 */
const REASONING_LADDER = ["off", "none", "low"] as const;

/**
 * Every thinking level this project can send. A provider's 400 names the values
 * it accepts; this set is what lets the parser tell a real rung from any other
 * quoted word in the error.
 */
const REASONING_RUNGS = new Set([
  "off", "none", "minimal", "low", "medium", "high", "xhigh", "max",
]);
const reasoningRungs = new Map<string, readonly string[]>();

/**
 * Cooldown and reasoning-rung state is keyed per model AND per gateway: two
 * legs can legitimately host the same id, and a rate-limited `pampa-go` on
 * the primary says nothing about another gateway's view of that id.
 */
const stateKey = (baseUrl: string, model: string): string => `${baseUrl}::${model}`;

/** The level to send for this leg+model; undefined means omit the field. */
function reasoningEffortFor(stateId: string): string | undefined {
  if (!reasoningRungs.has(stateId)) return REASONING_LADDER[0];
  return reasoningRungs.get(stateId)![0];
}

/**
 * Rung names quoted in a 400 body, e.g. "must be one of `low`, `medium`".
 *
 * Only a known rung counts, and that filter is load-bearing rather than tidy.
 * Gateways that answer with JSON (OpenRouter does) escape their quotes:
 *
 *   {"error":{"message":"reasoning_effort: Invalid option: expected one of
 *    \"max\"|\"xhigh\"|\"high\"|\"medium\"|\"low\"|\"minimal\"|\"none\""}}
 *
 * A naive quoted-word scan matches the object's own keys first — `"error"`,
 * `"message"`, `"code"` — producing a non-empty set that contains no rung. The
 * caller then filters the ladder down to nothing, concludes the model cannot be
 * salvaged, and fails the call on its first attempt instead of advancing to the
 * level the provider just named. That is why every model answered 400 on a
 * gateway whose error envelope is JSON.
 *
 * An unrecognised wording leaves the set empty, which the caller treats as "no
 * advice" and walks the ladder blind.
 */
export function offeredEfforts(body: string): Set<string> {
  const out = new Set<string>();
  for (const m of body.matchAll(/[`'"\\]([a-z]+)[`'"\\]/gi)) {
    const rung = m[1]!.toLowerCase();
    if (REASONING_RUNGS.has(rung)) out.add(rung);
  }
  return out;
}

const onCooldown = (stateId: string): boolean => (cooldownUntil.get(stateId) ?? 0) > Date.now();
const setCooldown = (stateId: string, ms: number): void => {
  cooldownUntil.set(stateId, Date.now() + ms);
};
/** Test hook — lets a suite assert fallback behaviour deterministically. */
export function resetModelCooldowns(): void {
  cooldownUntil.clear();
  reasoningRungs.clear();
}

// ---------------------------------------------------------------------------
// Request
// ---------------------------------------------------------------------------

/** Worth another attempt: overload, rate limit, or a gateway having a moment. */
const TRANSIENT = new Set([408, 409, 425, 429, 500, 502, 503, 504, 520, 522, 524]);

const MAX_TRIES_PER_MODEL = 3;
/** Above this a Retry-After is not worth honouring mid-scan — fall through instead. */
const RETRY_AFTER_CEILING_MS = 5_000;

interface Usage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
}

const sleep = (ms: number, signal?: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(new Error("aborted"));
      },
      { once: true }
    );
  });

function envInt(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

export interface ChatJsonResult<T> {
  value: T;
  /** The model that actually served this call — may be a fallback, not chain[0]. */
  model: string;
  usage?: Usage;
}

/**
 * One chat completion with strict JSON contract enforcement.
 *
 * Failure ladder, cheapest recovery first:
 *   1. transient HTTP  -> retry the same model with backoff (honouring Retry-After)
 *   2. bad JSON/schema -> retry the same model once with a repair instruction
 *   3. model unusable  -> cool it down and move to the next model in the chain
 *   4. gateway dead    -> a 401 retires the REST of that gateway's models (its
 *      key is wrong for all of them) and the walk moves to the legacy leg; a
 *      rate-limited model cools for five minutes while the next leg carries
 *      the scan, and the primary resumes as soon as the cooldown expires.
 *
 * Only when every leg is exhausted does this throw, and the error carries one
 * line per model attempted so the transcript explains itself.
 */
export async function chatJson<T>(opts: {
  apiKey: string;
  /** Ordered chain — normally from `makeChainResolver` (or `resolveChain`). */
  models: string[];
  system: string;
  user: string;
  schema: z.ZodType<T>;
  maxTokens?: number;
  temperature?: number;
  /** Overrides AI_TIMEOUT_MS. */
  timeoutMs?: number;
  signal?: AbortSignal;
  onEvent?: (event: AnalystEvent) => void;
  /** Used in transcripts and error messages, e.g. "RT-01" or "JUDGE". */
  label: string;
  /**
   * Which pipeline role is calling. With a Gnani primary configured this
   * routes the LEGACY fallback leg's own pin family (`AI_MODEL_<ROLE>)`, so
   * a role-specific fallback keeps its family diversity under rate limits.
   */
  role?: Role;
}): Promise<ChatJsonResult<T>> {
  const {
    apiKey,
    models,
    system,
    user,
    schema,
    maxTokens = 4000,
    temperature = 0.2,
    timeoutMs = envInt("AI_TIMEOUT_MS", 90_000),
    signal,
    onEvent,
    label,
    role,
  } = opts;

  const chain = models.filter(Boolean);

  // --- legs ----------------------------------------------------------------
  // Leg 0 is whatever the caller resolved for the primary (its models, its
  // key — `providerApiKey()` already resolves the Gnani key when one is
  // configured). One legacy leg is appended from env alone, and ONLY when it
  // points at a different gateway: that single rule keeps a no-Gnani
  // deployment byte-identical to the old single-provider walk.
  interface Leg {
    baseUrl: string;
    apiKey: string;
    models: string[];
    /** Name of the env var whose key serves this leg, for failure copy. */
    keyEnv: string;
    /** Name of the env var that pins this leg's models, for failure copy. */
    modelEnv: string;
  }
  const trafficPrimaryIsGnani = (value: string): boolean =>
    Boolean(gnaniBaseUrl()) && value === gnaniBaseUrl();
  const primaryBase = providerBaseUrl();
  const legs: Leg[] = [
    {
      baseUrl: primaryBase,
      apiKey,
      models: chain,
      keyEnv: trafficPrimaryIsGnani(primaryBase) ? "AI_API_KEY_GNANI" : "AI_API_KEY",
      modelEnv: trafficPrimaryIsGnani(primaryBase) ? "AI_GNANI_MODEL" : "AI_MODEL",
    },
  ];
  const legacyBase =
    normalizeBaseUrl((process.env.AI_BASE_URL ?? "").trim()) || DEFAULT_BASE_URL;
  const legacyKey = (process.env.AI_API_KEY ?? "").trim();
  if (legacyKey && legacyBase !== primaryBase) {
    // Legacy pins stay with the legacy gateway: an operator's `AI_MODEL_*`
    // ids were written for this gateway, not for the primary's.
    const perRole = role ? process.env[`AI_MODEL_${role.toUpperCase()}`] : undefined;
    const pinned = [perRole, process.env.AI_MODEL]
      .flatMap((raw) => (raw ?? "").split(","))
      .map((s) => s.trim())
      .filter(Boolean);
    const fallbackModels = pinned.length
      ? pinned
      : await (async () => {
          const { resolveModelPool } = await import("./models.js");
          return resolveModelPool({ baseUrl: legacyBase, apiKey: legacyKey, signal });
        })();
    if (fallbackModels.length) {
      legs.push({
        baseUrl: legacyBase,
        apiKey: legacyKey,
        models: fallbackModels,
        keyEnv: "AI_API_KEY",
        modelEnv: "AI_MODEL",
      });
    }
  }

  if (!legs.some((leg) => leg.models.length > 0)) {
    const hint = legs
      .map((leg) => `set ${leg.modelEnv} (or its per-role pin), or make ${leg.baseUrl}/models reachable`)
      .join("; ");
    throw new ProviderError(`${label}: no model configured — ${hint}`);
  }

  const detail: string[] = [];
  /** Flat attempt order: every model of every leg, primary first. */
  const attempts = legs.flatMap((leg) => leg.models.map((model) => ({ leg, model })));
  /** Gateways whose key answered 401 — the rest of their models are skipped. */
  const deadLegs = new Set<string>();
  let authKilled = false;
  let failedNonAuth = false;
  const triedIds: string[] = [];

  const tryModel =
    (leg: Leg) =>
    async (
      model: string,
      repair: boolean
    ): Promise<{ json: unknown; usage?: Usage }> => {
      const call = async (): Promise<{ json: unknown; usage?: Usage }> => {
        // compose our own deadline with the caller's cancellation signal
        const timeout = AbortSignal.timeout(timeoutMs);
        const composed = signal ? AbortSignal.any([signal, timeout]) : timeout;

        const headers: Record<string, string> = { "Content-Type": "application/json" };
        if (leg.apiKey) headers.Authorization = `Bearer ${leg.apiKey}`;

        const effortKey = stateKey(leg.baseUrl, model);
        const effort = reasoningEffortFor(effortKey);

      const body = JSON.stringify({
        model,
        max_tokens: maxTokens,
        temperature,
        // Hybrid reasoning models can spend the ENTIRE max_tokens budget on
        // invisible reasoning tokens and emit no answer at all — reproduced
        // live: an attack-path call returned finish_reason=length with
        // 1200/1200 reasoning tokens and empty content, exactly on the
        // open-ended "think like an attacker" prompts that define the red
        // team. This pipeline needs the structured answer, not the essay, so
        // the cheapest thinking rung is requested and the field is dropped
        // only when the model honours none of them.
        ...(effort ? { reasoning_effort: effort } : {}),
        messages: [
          { role: "system", content: system + (repair ? REPAIR_SUFFIX : "") },
          { role: "user", content: user },
        ],
      });

      const res = await fetch(`${leg.baseUrl}/chat/completions`, {
        method: "POST",
        signal: composed,
        headers,
        body,
      });

      if (!res.ok) {
        const errorBody = await res.text().catch(() => "");
        const err = new ProviderError(
          `gateway ${res.status}: ${errorBody.slice(0, 300) || res.statusText}`,
          res.status
        );
        const tagged = err as ProviderError & {
          retryAfterMs?: number | null;
          reasoningRejected?: boolean;
        };
        tagged.retryAfterMs = parseRetryAfter(res.headers.get("retry-after"));
        // A thinking level the model does not offer must change the request
        // shape, not replay identically or be treated as a dead model. The
        // match is narrow: a generic 400 must not land here.
        if (res.status === 400 && /reasoning|thinking|effort/i.test(errorBody)) {
          const offered = offeredEfforts(errorBody);
          const tried = reasoningRungs.get(effortKey) ?? REASONING_LADDER;
          const remaining = tried.filter(
            (rung) => rung !== effort && (!offered.size || offered.has(rung))
          );
          reasoningRungs.set(effortKey, remaining);
          // No rung left means the next request omits the field entirely;
          // retrying it again for this reason would be the identical request.
          tagged.reasoningRejected = remaining.length > 0;
        }
        throw err;
      }

      const data = (await res.json()) as {
        choices?: Array<{
          message?: { content?: string | Array<{ type?: string; text?: string }> };
        }>;
        usage?: Usage;
        error?: { message?: string } | string;
      };
      const apiError = typeof data.error === "string" ? data.error : data.error?.message;
      if (apiError) {
        throw new ProviderError(`gateway: ${apiError.slice(0, 200)}`);
      }
      const content = Array.isArray(data.choices?.[0]?.message?.content)
        ? data.choices![0]!.message!.content!.map((p) => p.text ?? "").join("")
        : (data.choices?.[0]?.message?.content ?? "");
      return {
        json: extractJson(content),
        usage: data.usage,
      };
    };

    // (1) transient retries. Thinking-level discovery is a separate budget:
    // each of those retries sends a strictly cheaper, different request, so it
    // must not eat the transient retries this model gets for a 429 or a blip.
    let lastErr: unknown;
    let transientTries = 0;
    const maxAttempts = MAX_TRIES_PER_MODEL + REASONING_LADDER.length;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await call();
      } catch (err) {
        lastErr = err;
        if (signal?.aborted) throw err;

        const status = err instanceof ProviderError ? err.status : undefined;
        const network = !(err instanceof ProviderError);
        const retryable = network || (status !== undefined && TRANSIENT.has(status));
        if ((err as ProviderError & { reasoningRejected?: boolean }).reasoningRejected ?? false) {
          continue;
        }
        if (!retryable) throw err;
        transientTries++;
        if (transientTries >= MAX_TRIES_PER_MODEL || attempt === maxAttempts) throw err;

        let wait = 600 * 2 ** (transientTries - 1) + Math.floor(Math.random() * 300);
        const retryAfter = (err as { retryAfterMs?: number | null }).retryAfterMs ?? null;
        if (retryAfter !== null) {
          if (retryAfter > RETRY_AFTER_CEILING_MS) {
            // Not worth stalling a scan for — let the next model in the chain answer.
            throw err;
          }
          wait = Math.max(wait, retryAfter);
        }
        // Internal plumbing: retry mechanics never reach the user transcript.
        // A short stall the user cannot explain is better than teaching them
        // provider id prefixes and backoff maths they cannot act on.
        onEvent?.({
          agent: "SYSTEM",
          level: "warn",
          message: `${label}: ${model} returned ${status ?? "a network error"} — retry ${transientTries}/${MAX_TRIES_PER_MODEL - 1} in ${Math.round(wait)}ms`,
          internal: true,
        });
        await sleep(wait, signal);
      }
    }
    throw lastErr;
  };

  for (let i = 0; i < attempts.length; i++) {
    const { leg, model } = attempts[i]!;
    const stateId = stateKey(leg.baseUrl, model);
    triedIds.push(model);
    if (deadLegs.has(leg.baseUrl)) {
      detail.push(`${model}: skipped (${leg.keyEnv} was rejected with 401)`);
      continue;
    }
    if (onCooldown(stateId)) {
      detail.push(`${model}: skipped (cooling down after an earlier failure)`);
      continue;
    }
    try {
      let parsed: unknown;
      let usage: Usage | undefined;
      const first = await tryModel(leg)(model, false);
      parsed = first.json;
      usage = first.usage;

      try {
        return { value: schema.parse(parsed), model, usage };
      } catch (schemaError) {
        onEvent?.({
          agent: "SYSTEM",
          level: "warn",
          message: `${label}: ${model} output failed schema validation — retrying once with a repair instruction`,
          internal: true,
        });
        const repaired = await tryModel(leg)(model, true);
        try {
          return { value: schema.parse(repaired.json), model, usage: repaired.usage };
        } catch (secondError) {
          throw new ProviderError(
            `${label}: ${model} JSON still invalid after repair — ${String(secondError).slice(0, 240)}`
          );
        }
      }
    } catch (err) {
      if (signal?.aborted) throw err;

      // A bad key fails for every model on one gateway, so retire the REST of
      // that leg rather than churn through it — then give the next leg's key
      // its own chance. The failure becomes the scan's error only when no leg
      // survives, and it names the env var each dead key belongs to.
      if (err instanceof ProviderError && err.status === 401) {
        authKilled = true;
        if (!deadLegs.has(leg.baseUrl)) {
          deadLegs.add(leg.baseUrl);
          const remaining = attempts.slice(i + 1).filter((a) => a.leg.baseUrl === leg.baseUrl);
          if (remaining.length) {
            onEvent?.({
              agent: "SYSTEM",
              level: "warn",
              message: `${label}: ${leg.keyEnv} rejected (401) — skipping the remaining models on this gateway`,
              internal: true,
            });
            for (const a of remaining) {
              setCooldown(stateKey(a.leg.baseUrl, a.model), COOLDOWN_AUTH);
            }
          }
          detail.push(`${model}: ${leg.keyEnv} rejected (401)`);
          continue;
        }
      }

      failedNonAuth = true;
      const status = err instanceof ProviderError ? err.status : undefined;
      const message = String(err instanceof Error ? err.message : err).slice(0, 220);
      detail.push(`${i === 0 ? "" : "fallback "}${model}: ${message}`);

      // Cooldown taxonomy, cheapest assumption per status:
      //
      //   404 — the roster does not know this id. Day-long rest.
      //   402 — the account is out of credits for it. Ten minutes.
      //   429 — the model's own token-per-minute bucket is spent. Limits are
      //         per model on Groq (verified from the response headers: every
      //         id reports its own 8k TPM), so a sibling id of the same family
      //         still has a full bucket and must be tried rather than skipped.
      //         On a provider that does share family buckets, the sibling
      //         simply answers 429 too and is cooled down on its own.
      //   400 — a request-shape contract failure is not a transient glitch:
      //         nothing changes in 15 seconds. Rest it like a no-credit state.
      //   other — gateways having a moment. Short rest only.
      if (status === 404) setCooldown(stateId, COOLDOWN_GONE);
      else if (status === 402) setCooldown(stateId, COOLDOWN_NO_CREDIT);
      else if (status === 429) setCooldown(stateId, COOLDOWN_RATE_LIMIT);
      else if (status === 400) setCooldown(stateId, COOLDOWN_NO_CREDIT);
      else setCooldown(stateId, COOLDOWN_TRANSIENT);

      const next = attempts
        .slice(i + 1)
        .find(
          (a) =>
            !deadLegs.has(a.leg.baseUrl) && !onCooldown(stateKey(a.leg.baseUrl, a.model))
        );
      if (next) {
        onEvent?.({
          agent: "SYSTEM",
          level: "warn",
          message: `${label}: ${model} unusable (${status ?? "error"}) — falling back to ${next.model}`,
          internal: true,
        });
      }
    }
  }

  // The auth-only story is worth its own message: it names the env var each
  // dead key belongs to, so the fix is copy-and-paste rather than guesswork.
  if (authKilled && !failedNonAuth) {
    const hints = [
      ...new Set(
        legs.filter((leg) => deadLegs.has(leg.baseUrl)).map((leg) => leg.keyEnv)
      ),
    ];
    throw new ProviderError(
      `${label}: the gateway rejected the API key (401). Check ${hints.join(" / ")}.`,
      401
    );
  }

  throw new ProviderError(
    `${label}: every model in the chain failed. Tried ${triedIds.join(", ")}.`,
    undefined,
    detail
  );
}

const REPAIR_SUFFIX = `\n\nCRITICAL: your previous reply was not valid JSON for the requested schema. Reply with ONLY the JSON object, no prose and no markdown fences.`;

/** Honours `Retry-After` in both seconds and HTTP-date form; null when absent/unsane. */
function parseRetryAfter(header: string | null): number | null {
  if (!header) return null;
  const secs = Number(header);
  if (Number.isFinite(secs) && secs >= 0) return Math.min(secs * 1000, 120_000);
  const date = Date.parse(header);
  if (Number.isFinite(date)) return Math.max(0, Math.min(date - Date.now(), 120_000));
  return null;
}

/** Pull the first balanced JSON object/array out of an LLM reply. */
export function extractJson(text: string): unknown {
  const cleaned = text
    .replace(/```(?:json)?/gi, "")
    .replace(/```/g, "")
    .trim();
  const start = cleaned.search(/[[{]/);
  if (start === -1) throw new Error("no JSON found in model reply");
  const open = cleaned[start]!;
  const close = open === "{" ? "}" : "]";
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < cleaned.length; i++) {
    const c = cleaned[i]!;
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === open) depth++;
    else if (c === close) {
      depth--;
      if (depth === 0) {
        return JSON.parse(cleaned.slice(start, i + 1));
      }
    }
  }
  throw new Error("unbalanced JSON in model reply");
}

export interface ProviderStatus {
  baseUrl: string;
  reachable: boolean;
  /** Number of ids the gateway advertises; -1 when the probe failed. */
  modelCount: number;
}

/**
 * Read-only reachability probe: does the provider answer its model list with
 * the configured key? It reports reachability, not remaining quota — the free
 * tier's limits live with the provider and are not ours to read.
 */
export async function fetchProviderStatus(): Promise<ProviderStatus> {
  const baseUrl = providerBaseUrl();
  const key = providerApiKey();
  try {
    const headers: Record<string, string> = {};
    if (key) headers.Authorization = `Bearer ${key}`;
    const res = await fetch(`${baseUrl}/models`, {
      headers,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new ProviderError(
        `gateway /models ${res.status}: ${body.slice(0, 200) || res.statusText}`,
        res.status
      );
    }
    const body = (await res.json()) as { data?: unknown[] } | unknown[];
    const list = Array.isArray(body) ? body : (body.data ?? []);
    return { baseUrl, reachable: true, modelCount: list.length };
  } catch (err) {
    if (err instanceof ProviderError) throw err;
    return { baseUrl, reachable: false, modelCount: -1 };
  }
}

/** One-line cost/effort note for the transcript, so spend is visible while it happens. */
export function usageNote(usage?: Usage): string {
  if (!usage?.total_tokens) return "";
  const p = usage.prompt_tokens ?? 0;
  const c = usage.completion_tokens ?? 0;
  return ` (${p} in / ${c} out tokens)`;
}
