import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { chatJson, offeredEfforts, resetModelCooldowns } from "../packages/analyst/src/provider.js";

/**
 * The thinking-level recovery ladder.
 *
 * Hybrid reasoners reject a `reasoning_effort` they do not offer, so the first
 * call to a new model is expected to pay a 400 and retry one rung lower. That
 * recovery broke silently on any gateway whose error envelope is JSON: the
 * parser read the envelope's own keys (`error`, `message`, `code`) as if they
 * were the allowed rungs, filtered the ladder down to nothing, and gave up on
 * the first attempt.
 *
 * Observed live against OpenRouter — every model in the panel answered 400
 * `reasoning_effort: Invalid option` while `/models` reported them all healthy.
 * That is the worst shape of failure: the roster check passes, the scan runs,
 * and every model call dies on its first request.
 */

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    text: async () => JSON.stringify(body),
    json: async () => body,
  } as unknown as Response;
}

const OPENROUTER_REJECTION = {
  error: {
    message:
      'reasoning_effort: Invalid option: expected one of "max"|"xhigh"|"high"|"medium"|"low"|"minimal"|"none"',
    code: 400,
  },
};

const MANDATORY_REASONING = {
  error: { message: "Reasoning is mandatory for this endpoint and cannot be disabled.", code: 400 },
};

const ENV = ["AI_BASE_URL", "AI_API_KEY", "AI_GNANI_BASE_URL", "AI_API_KEY_GNANI"] as const;
let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved = {};
  for (const k of ENV) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
  process.env.AI_BASE_URL = "https://openrouter.ai/api/v1";
  process.env.AI_API_KEY = "sk-or-v1-test";
  resetModelCooldowns();
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetModelCooldowns();
  for (const k of ENV) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("offeredEfforts", () => {
  it("reads the rungs out of a JSON error envelope, not its keys", () => {
    const offered = offeredEfforts(JSON.stringify(OPENROUTER_REJECTION));
    expect([...offered].sort()).toEqual(["high", "low", "max", "medium", "minimal", "none", "xhigh"]);
    expect(offered.has("error")).toBe(false);
    expect(offered.has("message")).toBe(false);
    expect(offered.has("code")).toBe(false);
  });

  it("reads a backtick-quoted list", () => {
    const offered = offeredEfforts("reasoning_effort must be one of `low`, `medium`");
    expect([...offered].sort()).toEqual(["low", "medium"]);
  });

  it("returns nothing when the error names no rung", () => {
    expect(offeredEfforts(JSON.stringify(MANDATORY_REASONING)).size).toBe(0);
    expect(offeredEfforts("upstream timeout").size).toBe(0);
  });
});

describe("chatJson reasoning recovery", () => {
  it("walks down the ladder instead of failing on the first 400", async () => {
    const seen: Array<string | undefined> = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { reasoning_effort?: string };
      seen.push(body.reasoning_effort);
      if (body.reasoning_effort === "off") return jsonResponse(OPENROUTER_REJECTION, 400);
      if (body.reasoning_effort === "none") return jsonResponse(MANDATORY_REASONING, 400);
      return jsonResponse({ choices: [{ message: { content: '{"ok":true}' } }] });
    });

    const result = await chatJson({
      apiKey: "sk-or-v1-test",
      models: ["openai/gpt-oss-120b"],
      system: "Reply with JSON only.",
      user: 'Reply exactly {"ok":true}',
      schema: z.object({ ok: z.boolean() }),
      maxTokens: 40,
      label: "TEST",
    });

    expect(result.value).toEqual({ ok: true });
    expect(seen).toEqual(["off", "none", "low"]);
  });

  it("remembers the rung that worked for the next call in the same process", async () => {
    const seen: Array<string | undefined> = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { reasoning_effort?: string };
      seen.push(body.reasoning_effort);
      if (body.reasoning_effort === "off") return jsonResponse(OPENROUTER_REJECTION, 400);
      if (body.reasoning_effort === "none") return jsonResponse(MANDATORY_REASONING, 400);
      return jsonResponse({ choices: [{ message: { content: '{"ok":true}' } }] });
    });

    const call = () =>
      chatJson({
        apiKey: "sk-or-v1-test",
        models: ["openai/gpt-oss-120b"],
        system: "Reply with JSON only.",
        user: 'Reply exactly {"ok":true}',
        schema: z.object({ ok: z.boolean() }),
        maxTokens: 40,
        label: "TEST",
      });

    await call();
    seen.length = 0;
    await call();

    // The discovery cost is paid once per model per process, not per call.
    expect(seen).toEqual(["low"]);
  });
});
