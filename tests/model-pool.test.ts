import { describe, expect, it, beforeEach, afterEach } from "vitest";
import { selectFreeModels } from "../packages/analyst/src/models.js";
import type { ModelListing } from "../packages/analyst/src/openrouter.js";

/**
 * The free-model pool is discovered from OpenRouter's catalogue, so these tests
 * run against a fixed catalogue with no network. They pin the rules that decide
 * which models are allowed to analyse a customer's codebase — get one wrong and
 * either a paid model gets billed or a model that cannot answer JSON is asked to.
 */

const base = (over: Partial<ModelListing> & { id: string }): ModelListing => ({
  context_length: 200_000,
  pricing: { prompt: "0", completion: "0" },
  supported_parameters: ["structured_outputs"],
  architecture: { modality: "text->text", input_modalities: ["text"], output_modalities: ["text"] },
  ...over,
});

describe("selectFreeModels", () => {
  const saved = new Map<string, string | undefined>();
  beforeEach(() => saved.set("MODEL_MIN_CONTEXT", process.env.MODEL_MIN_CONTEXT));
  afterEach(() => {
    for (const [k, v] of saved) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it("accepts a plain free text model", () => {
    expect(selectFreeModels([base({ id: "vendor/free:free" })]).map((m) => m.id)).toEqual([
      "vendor/free:free",
    ]);
  });

  it("rejects anything that costs money", () => {
    const models = selectFreeModels([
      base({ id: "paid/prompt", pricing: { prompt: "0.5", completion: "0" } }),
      base({ id: "paid/completion", pricing: { prompt: "0", completion: "1.5" } }),
    ]);
    expect(models).toEqual([]);
  });

  it("rejects the openrouter/free router", () => {
    // It hides which model answered, which would make panel agreement meaningless.
    expect(selectFreeModels([base({ id: "openrouter/free" })])).toEqual([]);
  });

  it("rejects models with no structured or JSON output support", () => {
    // Without either, JSON rests entirely on the prompt — still workable, but not
    // a model we choose deliberately for a strict-contract role.
    expect(selectFreeModels([base({ id: "v/q", supported_parameters: ["temperature"] })])).toEqual(
      []
    );
    expect(
      selectFreeModels([base({ id: "v/r", supported_parameters: ["response_format"] })])
    ).toHaveLength(1);
  });

  it("rejects models that emit anything other than text", () => {
    const models = selectFreeModels([
      base({
        id: "v/audio",
        architecture: { modality: "text+image->text+audio", output_modalities: ["text", "audio"] },
      }),
    ]);
    expect(models).toEqual([]);
  });

  it("rejects models the catalogue says are expiring", () => {
    const now = Date.parse("2026-09-19T00:00:00Z");
    const models = selectFreeModels(
      [
        base({ id: "v/gone", expiration_date: "2026-09-01T00:00:00Z" }),
        base({ id: "v/going", expiration_date: "2027-01-01T00:00:00Z" }),
      ],
      { now }
    );
    expect(models.map((m) => m.id)).toEqual(["v/going"]);
  });

  it("enforces a minimum context window", () => {
    // The repo digest alone runs to ~60KB, so a small window truncates the code.
    const models = selectFreeModels(
      [base({ id: "v/tiny", context_length: 32_000 }), base({ id: "v/big", context_length: 200_000 })],
      { minContext: 100_000 }
    );
    expect(models.map((m) => m.id)).toEqual(["v/big"]);
  });

  it("ranks by measured coding ability, then context", () => {
    const models = selectFreeModels([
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

  it("tolerates a catalogue entry with no benchmarks at all", () => {
    const models = selectFreeModels([base({ id: "v/bare" })]);
    expect(models[0]!.codingIndex).toBeNull();
  });

  it("skips malformed entries instead of throwing", () => {
    const models = selectFreeModels([
      { id: "" } as ModelListing,
      base({ id: "v/ok" }),
    ]);
    expect(models.map((m) => m.id)).toEqual(["v/ok"]);
  });
});
