/**
 * Discovers the models the configured provider advertises.
 *
 * Why this exists rather than a hand-written list: hosted catalogues add and
 * retire ids without notice, so a hardcoded model id is a time bomb. This
 * project already shipped one — `google/gemini-2.0-flash-001` — that was
 * retired, and because the analyst runs inside the scan's try block, adding a
 * key would have failed every scan.
 *
 * The roster is OpenAI-shaped: ids are dependable, but pricing, modality and
 * benchmark metadata may be absent. The rules below therefore use only what a
 * listing actually carries:
 *   - `pricing` is enforced when present, unless MODEL_ALLOW_PRICED is set —
 *     some providers (Groq) publish per-token prices for every model while the
 *     free tier gates on quota, not on price, so rejecting priced rows would
 *     empty the pool
 *   - `supported_parameters` is enforced when present (JSON output)
 *   - `context_length` is enforced when present
 *   - `benchmarks...coding_index` ranks when present
 *
 * Cached per process for an hour. Any failure degrades to DEFAULT_MODEL_CHAIN,
 * so a gateway outage can never take scanning down.
 */
import {
  DEFAULT_MODEL_CHAIN,
  providerApiKey,
  providerBaseUrl,
  type ModelListing,
} from "./provider.js";

const CACHE_TTL_MS = 60 * 60 * 1000;

export interface ModelInfo {
  id: string;
  name: string;
  contextLength: number;
  /** Measured coding ability, when the roster has it. Higher is better. */
  codingIndex: number | null;
  intelligenceIndex: number | null;
  structured: boolean;
  responseFormat: boolean;
}

interface CachedCatalogue {
  at: number;
  models: ModelInfo[];
}

/**
 * The roster cache is keyed by gateway base. A deployment with both a primary
 * and a legacy gateway must not let the Gnani roster stand in for the Groq
 * roster an hour later — they are different catalogues.
 */
const cache = new Map<string, CachedCatalogue>();

/** Test hook — the cache is process-wide and would leak between assertions. */
export function clearModelCache(): void {
  cache.clear();
}

const ZERO = new Set(["0", "0.0", "0.000000", ""]);

/**
 * True only when a listing states a non-zero price. Missing pricing means the
 * gateway did not publish one — not that the model is paid.
 */
function isPriced(m: ModelListing): boolean {
  const p = m.pricing;
  if (!p) return false;
  const paid = (v: string | undefined): boolean => {
    const s = String(v ?? "");
    return s !== "" && !ZERO.has(s);
  };
  return paid(p.prompt) || paid(p.completion);
}

/**
 * Non-chat endpoints cannot answer a JSON role prompt. The extra patterns cover
 * hosted rosters that publish safety, reward, parsing, retrieval and translation
 * models alongside chat models with no metadata to distinguish them. `orpheus`
 * and `sonic` are Groq's speech ids, which publish text output like a chat row.
 */
const NON_CHAT =
  /(embed|whisper|tts|dall-?e|rerank|moderation|transcri|speech|audio|image|guard|safety|reward|parse|deplot|retriev|clip|calibration|translate|diffusion|vision|video|fuyu|kosmos|neva|vila|orpheus|sonic)/i;

/**
 * True when the operator opted into priced models.
 *
 * Groq lists a per-token price for every chat model because its metered plans
 * bill that way; the free tier is limited by request quota, not by refusing
 * priced ids. Without this switch that roster yields an empty pool and every
 * scan falls back to heuristics.
 */
function allowPriced(): boolean {
  return /^(1|true|yes|on)$/i.test((process.env.MODEL_ALLOW_PRICED ?? "").trim());
}

/**
 * Routers and user-defined chains hide which model answered, which defeats the
 * panel's corroboration count — one "model" could be three behind a `combo:`.
 */
function isRouter(id: string): boolean {
  return (
    /^combo:/i.test(id) ||
    /^kilo-auto\//i.test(id) ||
    /^openrouter\/free$/i.test(id) ||
    /(^|\/)(auto|free)$/i.test(id)
  );
}

/**
 * Why a roster entry was left out of the pool.
 *
 * Reported rather than silently dropped: "7 usable models" is a number nobody
 * can act on, whereas "11 rejected for context length, 4 for missing JSON" tells
 * an operator exactly which setting would widen the pool and by how much.
 */
export type RejectionReason =
  | "priced"
  | "router"
  | "no-json"
  | "non-text"
  | "small-context"
  | "expiring";

export interface ModelSurvey {
  /** Every roster entry considered. */
  total: number;
  /** Entries the gateway did not price (missing or zero). */
  unpriced: number;
  /** The usable pool, best first — identical to `selectAvailableModels`. */
  models: ModelInfo[];
  rejected: Record<RejectionReason, number>;
  /** The context floor this survey applied, so the report explains itself. */
  minContext: number;
}

/**
 * Filters the roster once and reports both what survived and what did not.
 *
 * `selectAvailableModels` is the same rules minus the bookkeeping, so there is
 * one implementation rather than a doctor that drifts from the scanner it
 * describes.
 */
export function surveyAvailableModels(
  catalogue: ModelListing[],
  opts: { minContext?: number; now?: number } = {}
): ModelSurvey {
  const minContext = opts.minContext ?? (Number(process.env.MODEL_MIN_CONTEXT) || 100_000);
  const now = opts.now ?? Date.now();
  const pricedAllowed = allowPriced();

  const rejected: Record<RejectionReason, number> = {
    priced: 0,
    router: 0,
    "no-json": 0,
    "non-text": 0,
    "small-context": 0,
    expiring: 0,
  };
  const picked: ModelInfo[] = [];
  let unpriced = 0;

  for (const m of catalogue) {
    if (!m?.id) continue;
    if (isPriced(m)) {
      if (!pricedAllowed) {
        rejected.priced++;
        continue;
      }
    } else {
      unpriced++;
    }
    if (isRouter(m.id)) {
      rejected.router++;
      continue;
    }

    // Metadata is optional on the gateway's roster. Enforce a capability only
    // when the listing actually states the parameters it supports.
    const params = m.supported_parameters;
    const structured = params?.includes("structured_outputs") ?? false;
    const responseFormat = params?.includes("response_format") ?? false;
    if (params?.length && !structured && !responseFormat) {
      rejected["no-json"]++;
      continue;
    }

    if (NON_CHAT.test(m.id)) {
      rejected["non-text"]++;
      continue;
    }

    // Text in, text out — only when the listing declares modalities.
    const outs = m.architecture?.output_modalities;
    if (outs?.length && (!outs.includes("text") || outs.length > 1)) {
      rejected["non-text"]++;
      continue;
    }

    // An unknown window is not a rejection: the gateway only lists models it
    // can route, and the digest is truncated by the caller regardless.
    if ((m.context_length ?? 0) > 0 && (m.context_length ?? 0) < minContext) {
      rejected["small-context"]++;
      continue;
    }

    // The roster tells us when a model is being retired; believe it.
    if (m.expiration_date) {
      const expires = Date.parse(m.expiration_date);
      if (Number.isFinite(expires) && expires < now) {
        rejected.expiring++;
        continue;
      }
    }

    picked.push({
      id: m.id,
      name: m.name ?? m.id,
      contextLength: m.context_length ?? 0,
      codingIndex: m.benchmarks?.artificial_analysis?.coding_index ?? null,
      intelligenceIndex: m.benchmarks?.artificial_analysis?.intelligence_index ?? null,
      structured,
      responseFormat,
    });
  }

  // Measured coding ability first, then context, then id for a stable order.
  picked.sort(
    (a, b) =>
      (b.codingIndex ?? -1) - (a.codingIndex ?? -1) ||
      b.contextLength - a.contextLength ||
      a.id.localeCompare(b.id)
  );

  return { total: catalogue.length, unpriced, models: picked, rejected, minContext };
}

/**
 * Pulls a usable model pool out of raw roster entries.
 *
 * Exported separately from the network call so the filtering rules can be tested
 * against a fixed catalogue, with no network and no cache involved.
 */
export function selectAvailableModels(
  catalogue: ModelListing[],
  opts: { minContext?: number; now?: number } = {}
): ModelInfo[] {
  return surveyAvailableModels(catalogue, opts).models;
}

/**
 * Raw roster entries, uncached. Empty array means "roster unavailable" —
 * callers must fall back rather than treat that as "no models exist".
 *
 * Exposed so diagnostics can explain a rejection instead of only reporting the
 * survivors; the pool itself is built from the same entries.
 */
export async function fetchCatalogue(
  opts: { baseUrl?: string; apiKey?: string; signal?: AbortSignal } = {}
): Promise<ModelListing[]> {
  try {
    const headers: Record<string, string> = {};
    const key = opts.apiKey ?? providerApiKey();
    if (key) headers.Authorization = `Bearer ${key}`;
    const base = opts.baseUrl ?? providerBaseUrl();
    const res = await fetch(`${base}/models`, {
      headers,
      signal: opts.signal ?? AbortSignal.timeout(30_000),
    });
    if (!res.ok) return [];
    const body = (await res.json()) as { data?: ModelListing[] } | ModelListing[];
    const list = Array.isArray(body) ? body : (body.data ?? []);
    return list.filter((m): m is ModelListing => Boolean(m?.id));
  } catch {
    return [];
  }
}

/**
 * The available model pool, best first. Empty array means "roster unavailable"
 * — callers must fall back rather than treat that as "no models exist".
 */
export async function listAvailableModels(
  opts: { baseUrl?: string; apiKey?: string; signal?: AbortSignal } = {}
): Promise<ModelInfo[]> {
  // The cache is per gateway: a discovery call aimed at the legacy base must
  // not be served by the primary's roster, and vice versa.
  const base = opts.baseUrl ?? providerBaseUrl();
  const cached = cache.get(base);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.models;
  try {
    const models = selectAvailableModels(await fetchCatalogue(opts));
    if (!models.length) return cached?.models ?? [];
    cache.set(base, { at: Date.now(), models });
    return models;
  } catch {
    return cached?.models ?? [];
  }
}

/**
 * Ordered model ids to try for a given job.
 *
 * Precedence: explicit env chain > discovered pool > shipped static fallback.
 * The discovered pool grows on its own as the gateway adds and retires models,
 * and is ordered by measured coding score when the roster carries one.
 */
export async function resolveModelPool(
  opts: {
    baseUrl?: string;
    apiKey?: string;
    /** Which env holds the operator's pin — the primary leg pins differ from the legacy ones. */
    pinEnv?: string;
    size?: number;
    signal?: AbortSignal;
  } = {}
): Promise<string[]> {
  const existing = (process.env[opts.pinEnv ?? "AI_MODEL"] ?? "").trim();
  if (existing) {
    return existing
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  const discovered = await listAvailableModels({
    baseUrl: opts.baseUrl,
    apiKey: opts.apiKey,
    signal: opts.signal,
  });
  const ids = discovered.length ? discovered.map((m) => m.id) : DEFAULT_MODEL_CHAIN;
  if (opts.size && opts.size > 0) return ids.slice(0, opts.size);
  return ids;
}

/** How many models a red-team panel should fan out across. */
export function panelSize(): number {
  const raw = (process.env.PANEL_SIZE ?? "").trim().toLowerCase();
  if (raw === "all" || raw === "max") return Number.MAX_SAFE_INTEGER;
  const n = Number(raw);
  // Five, not three: with one model per family each seat is a distinct
  // rate-limit pool, and free-tier providers are saturated often enough that a
  // wider bench is what keeps two or three members answering. Failed (429)
  // attempts are cheap; a one-voice panel is what costs coverage.
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 12) : 5;
}

/** Provider prefix — the cheapest proxy for "different weights" the roster offers. */
export function familyOf(id: string): string {
  return id.includes("/") ? (id.split("/")[0] ?? id) : id;
}

export interface PanelDiversity {
  panel: string[];
  /** Families in seating order. */
  families: string[];
  /** Seats whose family was already seated earlier — the panel's weak spot. */
  repeats: string[];
}

/**
 * Reads a panel back and says whether it is actually family-diverse.
 *
 * `diversifyByFamily` tops up from the remainder when the pool has fewer
 * families than seats, so a panel can be full and still contain two checkpoints
 * of one family. That is a reasonable trade — a fuller panel beats a smaller
 * one — but it must not be reported as independent corroboration, so the panel
 * is measured rather than assumed.
 */
export function panelDiversity(panel: string[]): PanelDiversity {
  const seen = new Set<string>();
  const families: string[] = [];
  const repeats: string[] = [];
  for (const id of panel) {
    const family = familyOf(id);
    if (seen.has(family)) repeats.push(id);
    else {
      seen.add(family);
      families.push(family);
    }
  }
  return { panel: [...panel], families, repeats };
}

export function diversifyByFamily(ids: string[], size: number): string[] {
  if (size <= 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    const family = familyOf(id);
    if (seen.has(family)) continue;
    seen.add(family);
    out.push(id);
    if (out.length === size) return out;
  }
  // Fewer families than requested: top up from the remainder, best-ranked
  // first, so the panel is never smaller than the pool allows.
  for (const id of ids) {
    if (out.length === size) break;
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

/**
 * Runs a task across several models in parallel and returns every success.
 *
 * Deliberately never throws: a panel exists to produce more evidence, so one
 * model failing must not lose the others. The caller decides what to do when
 * every model failed.
 */
export async function runPanel<T>(
  models: string[],
  task: (model: string) => Promise<T>,
  opts: {
    concurrency?: number;
    onEvent?: (message: string) => void;
    label?: string;
    /**
     * Phase-window fence: once this signal has fired, no further member is
     * STARTED. Without it the queue keeps pulling models whose every call
     * aborts mid-flight — wasted requests, and the panel only settles after
     * the whole queue has drained, not when the window requires.
     */
    signal?: AbortSignal;
  } = {}
): Promise<{ model: string; value: T }[]> {
  const concurrency = Math.max(1, opts.concurrency ?? 4);
  const out: { model: string; value: T }[] = [];
  let cursor = 0;

  const worker = async (): Promise<void> => {
    while (cursor < models.length && !opts.signal?.aborted) {
      const model = models[cursor++]!;
      try {
        out.push({ model, value: await task(model) });
      } catch (err) {
        opts.onEvent?.(
          `${opts.label ?? "panel"}: ${model} produced nothing — ${String(err).slice(0, 160)}`
        );
      }
    }
  };

  await Promise.all(Array.from({ length: Math.min(concurrency, models.length) }, worker));
  return out;
}
