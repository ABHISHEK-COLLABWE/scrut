/**
 * Discovers OpenRouter's free models from the live catalogue.
 *
 * Why this exists rather than a hand-written list: a hardcoded model id is a
 * time bomb. This project already shipped one — `google/gemini-2.0-flash-001` —
 * that OpenRouter retired, and because the analyst runs inside the scan's try
 * block, adding an API key would have failed every scan.
 *
 * The catalogue also carries far better signals than a human picking favourites:
 *   - `benchmarks.artificial_analysis.coding_index` — a measured coding score,
 *     so the pool is ordered by ability instead of guesswork
 *   - `architecture.output_modalities` — filters out audio/image models that
 *     cannot answer a JSON role prompt at all
 *   - `expiration_date` — the catalogue telling us a model is about to vanish
 *   - `supported_parameters` — whether structured/JSON output is available
 *
 * Cached per process for an hour. Any failure degrades to DEFAULT_MODEL_CHAIN,
 * so a catalogue outage can never take scanning down.
 */
import { DEFAULT_MODEL_CHAIN, type ModelListing } from "./openrouter.js";

const CATALOGUE_URL = "https://openrouter.ai/api/v1/models";
const CACHE_TTL_MS = 60 * 60 * 1000;

export interface ModelInfo {
  id: string;
  name: string;
  contextLength: number;
  /** Measured coding ability, when the catalogue has it. Higher is better. */
  codingIndex: number | null;
  intelligenceIndex: number | null;
  structured: boolean;
  responseFormat: boolean;
}

interface CachedCatalogue {
  at: number;
  models: ModelInfo[];
}

let cache: CachedCatalogue | null = null;

/** Test hook — the cache is process-wide and would leak between assertions. */
export function clearModelCache(): void {
  cache = null;
}

const ZERO = new Set(["0", "0.0", "0.000000", ""]);

/** True when both prompt and completion are free. */
function isFree(m: ModelListing): boolean {
  const p = m.pricing ?? {};
  return ZERO.has(String(p.prompt ?? "")) && ZERO.has(String(p.completion ?? ""));
}

/**
 * Why a catalogue entry was left out of the pool.
 *
 * Reported rather than silently dropped: "7 usable models" is a number nobody
 * can act on, whereas "11 rejected for context length, 4 for missing JSON" tells
 * an operator exactly which setting would widen the pool and by how much.
 */
export type RejectionReason =
  | "not-free"
  | "router"
  | "no-json"
  | "non-text"
  | "small-context"
  | "expiring";

export interface ModelSurvey {
  /** Every catalogue entry considered. */
  total: number;
  /** Entries priced at zero for both prompt and completion. */
  free: number;
  /** The usable pool, best first — identical to `selectFreeModels`. */
  models: ModelInfo[];
  rejected: Record<RejectionReason, number>;
  /** The context floor this survey applied, so the report explains itself. */
  minContext: number;
}

/**
 * Filters the catalogue once and reports both what survived and what did not.
 *
 * `selectFreeModels` is the same rules minus the bookkeeping, so there is one
 * implementation rather than a doctor that drifts from the scanner it describes.
 */
export function surveyFreeModels(
  catalogue: ModelListing[],
  opts: { minContext?: number; now?: number } = {}
): ModelSurvey {
  const minContext = opts.minContext ?? (Number(process.env.MODEL_MIN_CONTEXT) || 100_000);
  const now = opts.now ?? Date.now();

  const rejected: Record<RejectionReason, number> = {
    "not-free": 0,
    router: 0,
    "no-json": 0,
    "non-text": 0,
    "small-context": 0,
    expiring: 0,
  };
  const picked: ModelInfo[] = [];
  let free = 0;

  for (const m of catalogue) {
    if (!m?.id) continue;
    if (!isFree(m)) {
      rejected["not-free"]++;
      continue;
    }
    free++;
    // A router entry ("openrouter/free") picks a model for us, which defeats the
    // point of a panel: we would not know which model produced which finding.
    if (m.id.startsWith("openrouter/")) {
      rejected.router++;
      continue;
    }

    const params = m.supported_parameters ?? [];
    const structured = params.includes("structured_outputs");
    const responseFormat = params.includes("response_format");
    // Without one of these, JSON discipline rests entirely on the prompt. Still
    // workable (we validate and repair), but not a model we choose deliberately.
    if (!structured && !responseFormat) {
      rejected["no-json"]++;
      continue;
    }

    // Text in, text out. A model that emits audio cannot answer a role prompt.
    const outs = m.architecture?.output_modalities ?? ["text"];
    if (!outs.includes("text") || outs.length > 1) {
      rejected["non-text"]++;
      continue;
    }

    if ((m.context_length ?? 0) < minContext) {
      rejected["small-context"]++;
      continue;
    }

    // The catalogue tells us when a model is being retired; believe it.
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

  return { total: catalogue.length, free, models: picked, rejected, minContext };
}

/**
 * Pulls a usable free-model pool out of raw catalogue entries.
 *
 * Exported separately from the network call so the filtering rules can be tested
 * against a fixed catalogue, with no network and no cache involved.
 */
export function selectFreeModels(
  catalogue: ModelListing[],
  opts: { minContext?: number; now?: number } = {}
): ModelInfo[] {
  return surveyFreeModels(catalogue, opts).models;
}

/**
 * Raw catalogue entries, uncached. Empty array means "catalogue unavailable" —
 * callers must fall back rather than treat that as "no models exist".
 *
 * Exposed so diagnostics can explain a rejection instead of only reporting the
 * survivors; the pool itself is built from the same entries.
 */
export async function fetchCatalogue(
  opts: { signal?: AbortSignal } = {}
): Promise<ModelListing[]> {
  try {
    const res = await fetch(CATALOGUE_URL, {
      signal: opts.signal ?? AbortSignal.timeout(30_000),
    });
    if (!res.ok) return [];
    const { data } = (await res.json()) as { data?: ModelListing[] };
    return data ?? [];
  } catch {
    return [];
  }
}

/**
 * The free-model pool, best first. Empty array means "catalogue unavailable" —
 * callers must fall back rather than treat that as "no models exist".
 */
export async function listFreeModels(opts: { signal?: AbortSignal } = {}): Promise<ModelInfo[]> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.models;
  try {
    const models = selectFreeModels(await fetchCatalogue(opts));
    if (!models.length) return cache?.models ?? [];
    cache = { at: Date.now(), models };
    return models;
  } catch {
    return cache?.models ?? [];
  }
}

/**
 * Ordered model ids to try for a given job.
 *
 * Precedence: explicit env chain > discovered free pool > shipped static chain.
 * The discovered pool is what makes "use all of OpenRouter's free models" real:
 * it grows automatically as OpenRouter publishes new free models, and it is
 * ordered by measured coding score rather than by anyone's opinion.
 */
export async function resolveModelPool(
  opts: { size?: number; signal?: AbortSignal } = {}
): Promise<string[]> {
  const existing = process.env.OPENROUTER_MODEL?.trim();
  if (existing) {
    return existing
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
  }
  const discovered = await listFreeModels({ signal: opts.signal });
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

/**
 * Picks a panel with at most one model per provider family.
 *
 * The pool is ranked by measured coding score, so a naive top-N panel is the
 * N most popular free models on the platform — which are exactly the ones
 * every other free-tier account is hammering, and they rate-limit together.
 * Observed live: all three panel members 429 within the same second, the
 * panel contributes nothing, and the solo fallback does the work a panel
 * should have done.
 *
 * One model per family also sharpens the corroboration signal: independent
 * weights agreeing is evidence, two checkpoints of the same base model
 * agreeing is much less. Family here means the id prefix (`nvidia/`,
 * `qwen/`, …) — the cheapest proxy for distinct weights available from the
 * catalogue alone.
 */
/** Provider prefix — the cheapest proxy for "different weights" the catalogue offers. */
export function familyOf(id: string): string {
  return id.split("/")[0] ?? id;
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
