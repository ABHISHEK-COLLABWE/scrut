import { describe, expect, it, beforeEach, afterEach } from "vitest";
import {
  selectAvailableModels,
  surveyAvailableModels,
} from "../packages/analyst/src/models.js";
import type { ModelListing } from "../packages/analyst/src/provider.js";

/**
 * The pool is discovered from the configured gateway's OpenAI-shaped roster, so
 * these tests run against a fixed catalogue with no network. They pin the rules
 * that decide which models are allowed to analyse a customer's codebase.
 *
 * Unlike a hosted catalogue, the roster may carry no pricing, modality or
 * benchmark metadata at all. The rules therefore enforce a field only when the
 * listing states it — an absent price is not a paid model, and an absent
 * context window is not a zero-window model.
 */

const base = (over: Partial<ModelListing> & { id: string }): ModelListing => ({
  object: "model",
  ...over,
});

describe("selectAvailableModels", () => {
  const saved = new Map<string, string | undefined>();
  beforeEach(() => {
    saved.set("MODEL_MIN_CONTEXT", process.env.MODEL_MIN_CONTEXT);
    saved.set("MODEL_ALLOW_PRICED", process.env.MODEL_ALLOW_PRICED);
    delete process.env.MODEL_ALLOW_PRICED;
  });
  afterEach(() => {
    for (const [k, v] of saved) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it("accepts a plain listing that carries only an id", () => {
    // The gateway's roster is the permitted pool; it need not repeat pricing.
    expect(selectAvailableModels([base({ id: "vendor/model-a" })]).map((m) => m.id)).toEqual([
      "vendor/model-a",
    ]);
  });

  it("rejects a listing that states a non-zero price", () => {
    const models = selectAvailableModels([
      base({ id: "paid/prompt", pricing: { prompt: "0.5", completion: "0" } }),
      base({ id: "paid/completion", pricing: { prompt: "0", completion: "1.5" } }),
    ]);
    expect(models).toEqual([]);
  });

  it("treats a zero price as free", () => {
    expect(
      selectAvailableModels([base({ id: "free/model", pricing: { prompt: "0", completion: "0" } })])
    ).toHaveLength(1);
  });

  it("keeps priced models when MODEL_ALLOW_PRICED is set", () => {
    // Groq publishes per-token prices on every chat model; its free tier gates
    // on quota rather than price, so an opt-in must widen the pool.
    process.env.MODEL_ALLOW_PRICED = "1";
    const models = selectAvailableModels([
      base({ id: "openai/gpt-oss-20b", pricing: { prompt: "0.000000075", completion: "0.0000003" } }),
    ]);
    expect(models.map((m) => m.id)).toEqual(["openai/gpt-oss-20b"]);
  });

  it("rejects speech ids that advertise text output", () => {
    // Groq's orpheus rows are TTS: text out, but not a chat endpoint.
    expect(
      selectAvailableModels([
        base({ id: "canopylabs/orpheus-v1-english", architecture: { output_modalities: ["text"] } }),
      ])
    ).toEqual([]);
  });

  it("rejects routers and user-defined chains", () => {
    // They hide which model answered, which would make panel agreement
    // meaningless — one "model" could be three behind a combo.
    for (const id of ["combo:default", "kilo-auto/free", "openrouter/free", "vendor/auto"]) {
      expect(selectAvailableModels([base({ id })]), id).toEqual([]);
    }
  });

  it("rejects declared models with no structured or JSON output support", () => {
    expect(
      selectAvailableModels([base({ id: "v/q", supported_parameters: ["temperature"] })])
    ).toEqual([]);
    expect(
      selectAvailableModels([base({ id: "v/r", supported_parameters: ["response_format"] })])
    ).toHaveLength(1);
  });

  it("accepts a listing that does not declare its parameters", () => {
    // Most gateway rows omit supported_parameters; the caller still validates
    // and repairs JSON, so this is a prompt-discipline risk, not a hard block.
    expect(selectAvailableModels([base({ id: "v/undeclared" })])).toHaveLength(1);
  });

  it("rejects non-chat endpoints", () => {
    expect(selectAvailableModels([base({ id: "v/text-embedding-3" })])).toEqual([]);
    expect(
      selectAvailableModels([
        base({
          id: "v/audio",
          architecture: { output_modalities: ["text", "audio"] },
        }),
      ])
    ).toEqual([]);
  });

  it("rejects models the roster says are expiring", () => {
    const now = Date.parse("2026-09-19T00:00:00Z");
    const models = selectAvailableModels(
      [
        base({ id: "v/gone", expiration_date: "2026-09-01T00:00:00Z" }),
        base({ id: "v/going", expiration_date: "2027-01-01T00:00:00Z" }),
      ],
      { now }
    );
    expect(models.map((m) => m.id)).toEqual(["v/going"]);
  });

  it("enforces a minimum context window only when the listing reports one", () => {
    // The repo digest alone runs to ~60KB, so a small window truncates the code.
    const models = selectAvailableModels(
      [
        base({ id: "v/tiny", context_length: 32_000 }),
        base({ id: "v/unknown" }),
        base({ id: "v/big", context_length: 200_000 }),
      ],
      { minContext: 100_000 }
    );
    expect(models.map((m) => m.id)).toEqual(["v/big", "v/unknown"]);
  });

  it("ranks by measured coding ability, then context", () => {
    const models = selectAvailableModels([
      base({ id: "v/weak", benchmarks: { artificial_analysis: { coding_index: 12 } } }),
      base({
        id: "v/strong",
        context_length: 150_000,
        benchmarks: { artificial_analysis: { coding_index: 48 } },
      }),
      base({ id: "v/unmeasured", context_length: 900_000 }),
    ]);
    // Ranked by coding_index when known; unmeasured models cannot outrank a
    // measured one on context alone, so their huge window does not deceive us.
    expect(models.map((m) => m.id)).toEqual(["v/strong", "v/weak", "v/unmeasured"]);
  });

  it("tolerates a listing with no benchmarks at all", () => {
    const models = selectAvailableModels([base({ id: "v/bare" })]);
    expect(models[0]!.codingIndex).toBeNull();
  });

  it("skips malformed entries instead of throwing", () => {
    const models = selectAvailableModels([{ id: "" } as ModelListing, base({ id: "v/ok" })]);
    expect(models.map((m) => m.id)).toEqual(["v/ok"]);
  });
});

/**
 * `models:doctor` explains the pool to an operator, which is only useful if the
 * explanation is derived from the same rules that built it. These tests pin
 * that: one pass, two views, and the counts always add up to the roster.
 */
describe("surveyAvailableModels", () => {
  const saved = process.env.MODEL_ALLOW_PRICED;
  beforeEach(() => {
    delete process.env.MODEL_ALLOW_PRICED;
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.MODEL_ALLOW_PRICED;
    else process.env.MODEL_ALLOW_PRICED = saved;
  });

  const catalogue: ModelListing[] = [
    base({ id: "good/one" }),
    base({ id: "good/two", context_length: 300_000 }),
    base({ id: "paid/model", pricing: { prompt: "0.1", completion: "0" } }),
    base({ id: "combo:default" }),
    base({ id: "nojson/model", supported_parameters: ["temperature"] }),
    base({ id: "image/model", architecture: { output_modalities: ["image", "text"] } }),
    base({ id: "small/model", context_length: 8_000 }),
    base({ id: "expired/model", expiration_date: "2020-01-01T00:00:00Z" }),
  ];

  it("agrees with selectAvailableModels exactly", () => {
    const survey = surveyAvailableModels(catalogue, {
      minContext: 100_000,
      now: Date.parse("2026-01-01"),
    });
    expect(survey.models).toEqual(
      selectAvailableModels(catalogue, { minContext: 100_000, now: Date.parse("2026-01-01") })
    );
    expect(survey.models.map((m) => m.id)).toEqual(["good/two", "good/one"]);
  });

  it("accounts for every entry it rejected", () => {
    const survey = surveyAvailableModels(catalogue, {
      minContext: 100_000,
      now: Date.parse("2026-01-01"),
    });
    expect(survey.total).toBe(catalogue.length);
    expect(survey.unpriced).toBe(7);
    expect(survey.rejected).toEqual({
      priced: 1,
      router: 1,
      "no-json": 1,
      "non-text": 1,
      "small-context": 1,
      expiring: 1,
    });
    const rejected = Object.values(survey.rejected).reduce((a, b) => a + b, 0);
    expect(survey.models.length + rejected).toBe(catalogue.length);
  });

  it("reports the context floor it applied", () => {
    expect(surveyAvailableModels(catalogue, { minContext: 32_000 }).minContext).toBe(32_000);
  });
});
