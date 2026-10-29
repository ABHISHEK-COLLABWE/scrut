import { z } from "zod";
import type { AnalystEvent } from "./interface.js";

const API_URL = "https://openrouter.ai/api/v1/chat/completions";

/**
 * Default model chain, tried in order.
 *
 * Every id here was checked against OpenRouter's live catalogue before being
 * written down. That check is not optional housekeeping: this file previously
 * defaulted to `google/gemini-2.0-flash-001`, which has since been retired from
 * the catalogue. A retired id does not degrade — OpenRouter answers 404, the
 * analyst throws, and because the analyst runs inside the scan's try block the
 * whole scan fails. A dead default silently converts a working product into one
 * that cannot scan anything the moment a key is added.
 *
 * So: assume any single id can disappear, and carry a chain instead. Free models
 * lead because they cost nothing, and every entry advertises structured/JSON
 * output. Prefer models with a large context window — the repo digest is ~60KB.
 */
export const DEFAULT_MODEL_CHAIN = [
  // Verified against the live catalogue and a real structured completion
  // (json_schema, reasoning off): 200 in ~5s. Two former leads were retired out
  // from under this chain — deepseek-v4-flash:free (404: "unavailable for free")
  // and nvidia/nemotron-3-super-120b-a12b:free (gone from the catalogue entirely,
  // Oct 2026, caught by the `npm run verify:ai` gate) — so neither is listed: a
  // dead first entry burns one attempt of every chain on every scan. The lead is
  // the id this chain already vouched for; the backstop is the structured sibling
  // from the same release. Both advertise response_format, which is what the
  // model survey requires, and carry no expiry in the catalogue. The
  // higher-scored but unstructured 1M-ctx ids (inkling, nemotron-3-ultra) stay
  // off: JSON discipline then rests on the prompt alone, which the survey calls
  // "workable, but not a model we choose deliberately" — the discovered pool
  // applies the same bar before they are ever picked.
  "google/gemma-4-31b-it:free", // 262k ctx, highest measured coding score in the pool
  "google/gemma-4-26b-a4b-it:free", // 262k ctx, response_format; separate id, separate quota
  "openrouter/free", // router that picks a free model for us
];

// This list is only reached when catalogue discovery fails (see models.ts), so
// it stays short. It is still checked against the live catalogue on every
// `npm run verify:ai` and `npm run models:doctor` run — a retired id here is a
// bug, not a fact of life.

/**
 * The subset of a raw OpenRouter catalogue entry this project actually reads.
 * Declared here so the free-model pool can be filtered against a fixed fixture
 * in tests without reaching for the network.
 */
export interface ModelListing {
  id: string;
  name?: string;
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
 * blind spots. Pointing `OPENROUTER_MODEL_BT` at a different family is the
 * cheapest accuracy win available here.
 */
export type Role = "recon" | "rt" | "bt" | "judge";

export class OpenRouterError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    /** One line per model attempted, so the failure is diagnosable from the transcript. */
    readonly detail: string[] = []
  ) {
    super(message);
    this.name = "OpenRouterError";
  }
}

// ---------------------------------------------------------------------------
// Model chain resolution
// ---------------------------------------------------------------------------

/**
 * Builds a resolver so callers ask for a role and get an ordered chain.
 * Precedence: per-role env > explicit override > OPENROUTER_MODEL > defaults.
 */
export function makeChainResolver(override?: string): (role: Role) => string[] {
  return (role: Role) => {
    const perRole = process.env[`OPENROUTER_MODEL_${role.toUpperCase()}`];
    for (const raw of [perRole, override, process.env.OPENROUTER_MODEL]) {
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
 * A static chain is a promise that exactly those ids are up right now, and free
 * tier ids are not often up: one 429 storm used to exhaust all three entries in
 * a few seconds and end the whole AI phase. The discovered pool is ranked by
 * measured coding score and usually runs to double digits, so the same storm
 * burns a handful of entries and the call still lands. Any explicit env pin
 * still wins — an operator who names models gets exactly those.
 */
export async function resolveChain(
  role: Role,
  override?: string,
  signal?: AbortSignal
): Promise<string[]> {
  const resolver = makeChainResolver(override);
  const pinned = resolver(role);
  if (pinned !== DEFAULT_MODEL_CHAIN) return pinned;
  const { resolveModelPool } = await import("./models.js");
  const pool = await resolveModelPool({ signal });
  return pool.length ? pool : pinned;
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
const COOLDOWN_GONE = 24 * 60 * 60 * 1000; // removed from the catalogue
const COOLDOWN_NO_CREDIT = 10 * 60 * 1000;
/**
 * Rate-limited entries sit out the rest of this scan, not a fixed clock: a
 * next call is minutes away and the quota will not have refilled, so retrying
 * the same id would just burn the next call's seconds too.
 */
const COOLDOWN_RATE_LIMIT = 5 * 60 * 1000;
const COOLDOWN_TRANSIENT = 15 * 1000;

/**
 * Models whose provider refuses a reasoning disable by contract — the request
 * carries `reasoning: { enabled: false }` and the upstream answers with a 400
 * like "Reasoning is mandatory for this endpoint and cannot be disabled".
 * Discovered per process: the first call to such a model pays one wasted
 * attempt, then every later call in this instance sends a bounded low-effort
 * reasoning body the provider actually accepts. Cleared together with the
 * cooldown map by the test hook below.
 */
const reasoningRequired = new Set<string>();

const onCooldown = (model: string): boolean => (cooldownUntil.get(model) ?? 0) > Date.now();
const setCooldown = (model: string, ms: number): void => {
  cooldownUntil.set(model, Date.now() + ms);
};
/** Test hook — lets a suite assert fallback behaviour deterministically. */
export function resetModelCooldowns(): void {
  cooldownUntil.clear();
  reasoningRequired.clear();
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
 *
 * Only when the whole chain is exhausted does this throw, and the error carries
 * one line per model attempted so the transcript explains itself.
 */
export async function chatJson<T>(opts: {
  apiKey: string;
  /** Ordered chain — normally from `makeChainResolver`. */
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
  } = opts;

  const chain = models.filter(Boolean);
  if (!chain.length) throw new OpenRouterError(`${label}: no model configured`);

  const detail: string[] = [];

  const tryModel = async (
    model: string,
    repair: boolean
  ): Promise<{ json: unknown; usage?: Usage }> => {
    const call = async (): Promise<{ json: unknown; usage?: Usage }> => {
      // compose our own deadline with the caller's cancellation signal
      const timeout = AbortSignal.timeout(timeoutMs);
      const composed = signal ? AbortSignal.any([signal, timeout]) : timeout;

      const res = await fetch(API_URL, {
        method: "POST",
        signal: composed,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
          "HTTP-Referer": process.env.APP_URL ?? "https://loopguardsec.vercel.app",
          "X-Title": "Secura",
        },
        body: JSON.stringify({
          model,
          max_tokens: maxTokens,
          temperature,
          // Hybrid reasoning models (deepseek-v4 among them) can spend the
          // ENTIRE max_tokens budget on invisible reasoning tokens and emit no
          // answer at all — reproduced live: an attack-path call returned
          // finish_reason=length with 1200/1200 reasoning tokens and empty
          // content, exactly on the open-ended "think like an attacker" prompts
          // that define the red team. Closed tasks ("assess this") never
          // triggered it, which is why only the red team ever stalled. This
          // pipeline needs the structured answer, not the essay, so reasoning
          // is explicitly off; the provider ignores softer knobs like
          // reasoning.effort here, so a hard disable is the only reliable form.
          //
          // One contract exception, learned live: some free endpoints REFUSE a
          // reasoning disable outright (recursive/flint answers 400 "Reasoning
          // is mandatory for this endpoint and cannot be disabled") and would
          // burn every attempt at that shape forever. Once such a 400 is seen,
          // later calls flip to a bounded low effort — enough control to keep
          // the reasoning budget small while honouring the provider's rule.
          ...(reasoningRequired.has(model)
            ? { reasoning: { effort: "low" } }
            : { reasoning: { enabled: false } }),
          messages: [
            { role: "system", content: system + (repair ? REPAIR_SUFFIX : "") },
            { role: "user", content: user },
          ],
        }),
      });

      if (!res.ok) {
        const body = await res.text().catch(() => "");
        const err = new OpenRouterError(
          `openrouter ${res.status}: ${body.slice(0, 300) || res.statusText}`,
          res.status
        );
        const tagged = err as OpenRouterError & {
          retryAfterMs?: number | null;
          reasoningMandatory?: boolean;
        };
        tagged.retryAfterMs = parseRetryAfter(res.headers.get("retry-after"));
        // The provider-contract case is special-cased by the retry ladder: a
        // reasoning disable the upstream refuses must flip the request shape,
        // not replay identically or be treated as a dead model. Matching the
        // observed wording (plus close variants) keeps this narrow — a generic
        // 400 must not dwell here.
        if (
          res.status === 400 &&
          /reasoning\s+(?:is mandatory|cannot be disabled|is required)/i.test(body)
        ) {
          reasoningRequired.add(model);
          tagged.reasoningMandatory = true;
        }
        throw err;
      }

      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: Usage;
        error?: { message?: string };
      };
      if (data.error?.message) {
        throw new OpenRouterError(`openrouter: ${data.error.message.slice(0, 200)}`);
      }
      return {
        json: extractJson(data.choices?.[0]?.message?.content ?? ""),
        usage: data.usage,
      };
    };

    // (1) transient retries
    let lastErr: unknown;
    for (let attempt = 1; attempt <= MAX_TRIES_PER_MODEL; attempt++) {
      try {
        return await call();
      } catch (err) {
        lastErr = err;
        if (signal?.aborted) throw err;

        const status = err instanceof OpenRouterError ? err.status : undefined;
        const network = !(err instanceof OpenRouterError);
        const retryable = network || (status !== undefined && TRANSIENT.has(status));
        // The reasoning-contract flip is deterministic and cheap: the shape is
        // now known-bad, so retry this model immediately with the bounded
        // effort body, without backoff. Bounded by the same per-model tries.
        if (
          attempt < MAX_TRIES_PER_MODEL &&
          ((err as OpenRouterError & { reasoningMandatory?: boolean }).reasoningMandatory ?? false)
        ) {
          continue;
        }
        if (!retryable || attempt === MAX_TRIES_PER_MODEL) throw err;

        let wait = 600 * 2 ** (attempt - 1) + Math.floor(Math.random() * 300);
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
          message: `${label}: ${model} returned ${status ?? "a network error"} — retry ${attempt}/${MAX_TRIES_PER_MODEL - 1} in ${Math.round(wait)}ms`,
          internal: true,
        });
        await sleep(wait, signal);
      }
    }
    throw lastErr;
  };

  for (const model of chain) {
    if (onCooldown(model)) {
      detail.push(`${model}: skipped (cooling down after an earlier failure)`);
      continue;
    }
    try {
      let parsed: unknown;
      let usage: Usage | undefined;
      const first = await tryModel(model, false);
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
        const repaired = await tryModel(model, true);
        try {
          return { value: schema.parse(repaired.json), model, usage: repaired.usage };
        } catch (secondError) {
          throw new OpenRouterError(
            `${label}: ${model} JSON still invalid after repair — ${String(secondError).slice(0, 240)}`
          );
        }
      }
    } catch (err) {
      // A bad key fails for every model, so stop rather than churn through the chain.
      if (err instanceof OpenRouterError && err.status === 401) {
        throw new OpenRouterError(
          `${label}: OpenRouter rejected the API key (401). Check OPENROUTER_API_KEY.`,
          401
        );
      }
      if (signal?.aborted) throw err;

      const status = err instanceof OpenRouterError ? err.status : undefined;
      const message = String(err instanceof Error ? err.message : err).slice(0, 220);
      detail.push(`${chain.indexOf(model) === 0 ? "" : "fallback "}${model}: ${message}`);

      // Cooldown taxonomy, cheapest assumption per status:
      //
      //   404 — the catalogue no longer knows this id. Day-long rest.
      //   402 — the account is out of credits for it. Ten minutes.
      //   429 — rate limits move over a provider's whole model FAMILY in one
      //         burst (observed live: both gemma ids rate-limited within a
      //         minute of each other), so sit every family member in this
      //         chain out at once. The walk then jumps to a different
      //         provider's weights immediately instead of burning correlated
      //         attempts on ids that share the same upstream bucket.
      //   400 — a request-shape contract failure is not a transient glitch:
      //         nothing changes in 15 seconds. Rest it like a no-credit state.
      //   other — gateways having a moment. Short rest only.
      if (status === 404) setCooldown(model, COOLDOWN_GONE);
      else if (status === 402) setCooldown(model, COOLDOWN_NO_CREDIT);
      else if (status === 429) {
        const family = model.split("/")[0] ?? model;
        for (const other of chain) {
          if (other.split("/")[0] === family) setCooldown(other, COOLDOWN_RATE_LIMIT);
        }
      } else if (status === 400) setCooldown(model, COOLDOWN_NO_CREDIT);
      else setCooldown(model, COOLDOWN_TRANSIENT);

      const next = chain.slice(chain.indexOf(model) + 1).find((m) => !onCooldown(m));
      if (next) {
        onEvent?.({
          agent: "SYSTEM",
          level: "warn",
          message: `${label}: ${model} unusable (${status ?? "error"}) — falling back to ${next}`,
          internal: true,
        });
      }
    }
  }

  throw new OpenRouterError(
    `${label}: every model in the chain failed. Tried ${chain.join(", ")}.`,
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

export interface KeyStatus {
  label: string;
  /** False once the account has ever purchased credits. */
  isFreeTier: boolean;
  /** Free-model requests allowed per UTC day. Null when the account has no cap. */
  freeDailyLimit: number | null;
  freeDailyUsed: number | null;
  freeDailyRemaining: number | null;
  usageUsd: number | null;
}

/**
 * Read the account's own rate-limit state instead of guessing it.
 *
 * Free-model allowances are the binding constraint on this product's AI spend:
 * a buddy-mode scan costs roughly (recon turns + 3) requests, and if the daily
 * allowance runs out the analyst falls through the chain to the offline
 * heuristic — which still produces a report, so the exhaustion is otherwise
 * invisible. Reading the real numbers from the API is the only honest way to
 * plan capacity, and the numbers are not ours to hardcode.
 */
export async function fetchKeyStatus(apiKey: string): Promise<KeyStatus> {
  const res = await fetch("https://openrouter.ai/api/v1/key", {
    headers: { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => "");
    throw new OpenRouterError(
      `openrouter /api/v1/key ${res.status}: ${body.slice(0, 200) || res.statusText}`,
      res.status
    );
  }
  const { data } = (await res.json()) as {
    data?: {
      label?: string;
      is_free_tier?: boolean;
      usage?: number;
      free_model_daily_requests?: { used?: number; limit?: number; remaining?: number };
    };
  };
  const free = data?.free_model_daily_requests;
  return {
    label: data?.label ?? "(unnamed)",
    isFreeTier: data?.is_free_tier ?? false,
    freeDailyLimit: free?.limit ?? null,
    freeDailyUsed: free?.used ?? null,
    freeDailyRemaining: free?.remaining ?? null,
    usageUsd: data?.usage ?? null,
  };
}

/** One-line cost/effort note for the transcript, so spend is visible while it happens. */
export function usageNote(usage?: Usage): string {
  if (!usage?.total_tokens) return "";
  const p = usage.prompt_tokens ?? 0;
  const c = usage.completion_tokens ?? 0;
  return ` (${p} in / ${c} out tokens)`;
}
