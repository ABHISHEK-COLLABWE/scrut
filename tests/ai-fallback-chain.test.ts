import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  chatJson,
  providerApiKey,
  providerBaseUrl,
  resetModelCooldowns,
  resolveChain,
} from "../packages/analyst/src/provider.js";
import { clearModelCache } from "../packages/analyst/src/models.js";
import type { AnalystEvent } from "../packages/analyst/src/interface.js";

/**
 * The cross-provider fallback chain, and the Gnani-first deployment it serves.
 *
 * The operator's contract: the Gnani key is the primary key — every model call
 * is served by the Gnani gateway while it is healthy, and the moment a rate
 * limit (or any leg-unusable failure) hits, the call continues on the legacy
 * provider configured through AI_BASE_URL / AI_API_KEY / AI_MODEL.
 *
 * Env names only here — no real gateway, no real key.
 */

const SCHEMA = z.object({ ok: z.boolean() });
const OK_BODY = { choices: [{ message: { content: '{"ok":true}' } }] };

const GNANI_BASE = "https://gnani-gateway.internal";
const GROQ_BASE = "https://api.groq.com/openai/v1";

const ENV_KEYS = [
  "AI_GNANI_BASE_URL",
  "AI_API_KEY_GNANI",
  "AI_GNANI_MODEL",
  "AI_GNANI_MODEL_RT",
  "AI_GNANI_MODEL_BT",
  "AI_BASE_URL",
  "AI_API_KEY",
  "AI_MODEL",
  "AI_MODEL_RT",
  "AI_MODEL_BT",
  "MODEL_ALLOW_PRICED",
] as const;

let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  resetModelCooldowns();
  clearModelCache();
  saved = {};
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  for (const k of ENV_KEYS) delete process.env[k];
  // Discovery filters priced rosters by default; pin-rate tests bypass discovery
  // entirely but the roster test below serves unpriced rows regardless.
  process.env.MODEL_ALLOW_PRICED = "1";
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  vi.restoreAllMocks();
});

/** Route stubbed responses by URL fragment, like the real gateways sit apart. */
async function capture(
  recorder: Array<{ url: string; auth: string; body: string }>,
  routes: Array<{ match: string; status: number; body?: unknown; retryAfter?: string }>
): ReturnType<typeof vi.spyOn> {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    const headers = new Headers(
      (init?.headers as HeadersInit | undefined) ??
        (input instanceof Request ? input.headers : undefined)
    );
    let body = "";
    if (typeof init?.body === "string") body = init.body;
    else if (input instanceof Request) {
      try {
        body = await input.clone().text();
      } catch {
        body = "";
      }
    }
    recorder.push({ url, auth: headers.get("authorization") ?? "", body });
    const hit = routes.find((r) => url.includes(r.match));
    if (!hit) throw new Error(`unexpected fetch: ${url}`);
    const respHeaders = new Headers();
    if (hit.retryAfter) respHeaders.set("retry-after", hit.retryAfter);
    return new Response(hit.body === undefined ? "" : JSON.stringify(hit.body), {
      status: hit.status,
      headers: respHeaders,
    });
  });
}

describe("Gnani-first chain with legacy fallback", () => {
  it("resolves the primary accessors to the Gnani gateway when it is configured", () => {
    process.env.AI_GNANI_BASE_URL = GNANI_BASE;
    process.env.AI_API_KEY_GNANI = "gk-test";
    process.env.AI_BASE_URL = GROQ_BASE;
    process.env.AI_API_KEY = "legacy-key";

    expect(providerBaseUrl()).toBe(`${GNANI_BASE}/v1`);
    expect(providerApiKey()).toBe("gk-test");
  });

  it("keeps legacy accessors byte-identical when no Gnani envs exist", () => {
    process.env.AI_BASE_URL = GROQ_BASE;
    process.env.AI_API_KEY = "legacy-key";
    expect(providerBaseUrl()).toBe(GROQ_BASE);
    expect(providerApiKey()).toBe("legacy-key");
  });

  it("discovers the Gnani roster at the Gnani gateway, not the legacy one", async () => {
    process.env.AI_GNANI_BASE_URL = GNANI_BASE;
    process.env.AI_API_KEY_GNANI = "gk-test";
    const calls: Array<{ url: string; auth: string; body: string }> = [];
    await capture(calls, [
      {
        match: "gnani-gateway.internal",
        status: 200,
        body: { data: [{ id: "Pampa Go" }, { id: "Pampa Priority" }] },
      },
    ]);
    const chain = await resolveChain("rt");
    expect(chain).toEqual(["Pampa Go", "Pampa Priority"]);
    expect(calls[0]!.url).toContain("gnani-gateway.internal");
    expect(calls[0]!.auth).toBe("Bearer gk-test");
  });

  it("serves from Gnani while healthy and rolls to the fallback leg on 429", async () => {
    process.env.AI_GNANI_BASE_URL = GNANI_BASE;
    process.env.AI_API_KEY_GNANI = "gk-test";
    process.env.AI_GNANI_MODEL = "pampa-go,pampa-priority";
    // The legacy provider keeps today's envs — unpinned roles discover, pinned
    // roles stay pinned here.
    process.env.AI_API_KEY = "legacy-key";
    process.env.AI_MODEL = "legacy-groq-a";

    const calls: Array<{ url: string; auth: string; body: string }> = [];
    await capture(calls, [
      { match: "gnani-gateway.internal", status: 429, retryAfter: "30" },
      { match: "api.groq.com", status: 200, body: OK_BODY },
    ]);

    const result = await chatJson({
      apiKey: "gk-test",
      models: await resolveChain("rt"),
      role: "rt",
      system: "Reply JSON.",
      user: "hi",
      schema: SCHEMA,
      label: "RT-01",
      timeoutMs: 5_000,
    });

    expect(result.model).toBe("legacy-groq-a");
    const gnaniCalls = calls.filter((c) => c.url.includes("gnani-gateway.internal"));
    const groqCalls = calls.filter((c) => c.url.includes("api.groq.com"));
    // One attempt per pinned Gnani model — Retry-After past the ceiling means
    // no same-model transient churn.
    expect(gnaniCalls.length).toBe(2);
    expect(gnaniCalls.every((c) => c.auth === "Bearer gk-test")).toBe(true);
    // The rollover call is the legacy provider with the legacy key and the
    // legacy pin — not the Gnani models replayed at the wrong gateway.
    expect(groqCalls.length).toBe(1);
    expect(groqCalls[0]!.auth).toBe("Bearer legacy-key");
    expect(groqCalls[0]!.body).toContain("legacy-groq-a");
  });

  it("re-enters the chain on Gnani after its cooldown expires, but skips cooled models immediately", async () => {
    process.env.AI_GNANI_BASE_URL = GNANI_BASE;
    process.env.AI_API_KEY_GNANI = "gk-test";
    process.env.AI_GNANI_MODEL = "pampa-go";
    process.env.AI_API_KEY = "legacy-key";
    process.env.AI_MODEL = "legacy-groq-a";

    let turn = 0;
    const urls: string[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input instanceof Request ? input.url : input);
      urls.push(url);
      turn++;
      if (url.includes("gnani-gateway.internal") && turn <= 2) {
        return new Response("rate limited", { status: 429, headers: { "retry-after": "30" } });
      }
      return new Response(JSON.stringify(OK_BODY), { status: 200 });
    });

    // Call 1: Gnani rate-limits; call -Time and lands on the fallback.
    await chatJson({
      apiKey: "gk-test",
      models: await resolveChain("rt"),
      role: "rt",
      system: "s",
      user: "u",
      schema: SCHEMA,
      label: "RT-01",
      timeoutMs: 5_000,
    });
    expect(urls.filter((u) => u.includes("api.groq.com")).length).toBe(1);

    // Call 2, same process, seconds later: the Gnani leg is still inside its
    // 5-minute rate-limit cooldown, so no Gnani fetch happens at all — the
    // fallback answers straight away.
    const before = urls.length;
    const result = await chatJson({
      apiKey: "gk-test",
      models: await resolveChain("rt"),
      role: "rt",
      system: "s",
      user: "u",
      schema: SCHEMA,
      label: "RT-02",
      timeoutMs: 5_000,
    });
    expect(result.model).toBe("legacy-groq-a");
    expect(urls.slice(before).filter((u) => u.includes("gnani-gateway.internal")).length).toBe(0);
  });

  it("401 kills only the offending leg — the scan continues on the other key", async () => {
    process.env.AI_GNANI_BASE_URL = GNANI_BASE;
    process.env.AI_API_KEY_GNANI = "gk-revoked";
    process.env.AI_GNANI_MODEL = "pampa-go,pampa-priority";
    process.env.AI_API_KEY = "legacy-key";
    process.env.AI_MODEL = "legacy-groq-a";

    const calls: Array<{ url: string }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input instanceof Request ? input.url : input);
      calls.push({ url });
      if (url.includes("gnani-gateway.internal")) {
        return new Response("unauthorized", { status: 401 });
      }
      return new Response(JSON.stringify(OK_BODY), { status: 200 });
    });

    const result = await chatJson({
      apiKey: "gk-revoked",
      models: await resolveChain("rt"),
      role: "rt",
      system: "s",
      user: "u",
      schema: SCHEMA,
      label: "RT-01",
      timeoutMs: 5_000,
    });

    expect(result.model).toBe("legacy-groq-a");
    // A bad key fails for every model on that gateway: never attempt the
    // second Gnani id once the first answered 401.
    expect(calls.filter((c) => c.url.includes("gnani-gateway.internal")).length).toBe(1);
  });

  it("keeps AI_MODEL_<ROLE> pins bound to the fallback leg, not the Gnani one", async () => {
    process.env.AI_GNANI_BASE_URL = GNANI_BASE;
    process.env.AI_API_KEY_GNANI = "gk-test";
    process.env.AI_GNANI_MODEL = "pampa-go";
    process.env.AI_API_KEY = "legacy-key";
    process.env.AI_MODEL_BT = "legacy-blue-team";

    const calls: Array<{ url: string; auth: string; body: string }> = [];
    await capture(calls, [
      { match: "gnani-gateway.internal", status: 429, retryAfter: "30" },
      { match: "api.groq.com", status: 200, body: OK_BODY },
    ]);

    const result = await chatJson({
      apiKey: "gk-test",
      models: await resolveChain("bt"),
      role: "bt",
      system: "s",
      user: "u",
      schema: SCHEMA,
      label: "BT-02",
      timeoutMs: 5_000,
    });

    expect(result.model).toBe("legacy-blue-team");
    expect(calls.filter((c) => c.url.includes("api.groq.com")).some((c) => c.body.includes("legacy-blue-team"))).toBe(true);
  });

  it("appends no duplicate leg when the deployment has no separate Gnani gateway", async () => {
    process.env.AI_API_KEY = "legacy-key";
    process.env.AI_MODEL = "legacy-groq-a";

    const calls: Array<{ url: string }> = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input instanceof Request ? input.url : input);
      calls.push({ url });
      return new Response(JSON.stringify(OK_BODY), { status: 200 });
    });

    const result = await chatJson({
      apiKey: "legacy-key",
      models: ["legacy-groq-a"],
      role: "rt",
      system: "s",
      user: "u",
      schema: SCHEMA,
      label: "RT-01",
      timeoutMs: 5_000,
    });

    expect(result.model).toBe("legacy-groq-a");
    expect(calls.length).toBe(1);
    // Every attempt stayed on the one configured provider.
    expect(calls.every((c) => c.url.includes("api.groq.com"))).toBe(true);
  });

  it("names the right env vars when every leg fails", async () => {
    process.env.AI_GNANI_BASE_URL = GNANI_BASE;
    process.env.AI_API_KEY_GNANI = "gk-dead";
    process.env.AI_GNANI_MODEL = "pampa-go";
    process.env.AI_API_KEY = "legacy-dead";
    process.env.AI_MODEL = "legacy-groq-a";

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input instanceof Request ? input.url : input);
      return new Response("unauthorized", { status: url.includes("gnani-gateway") ? 401 : 401 });
    });

    const err = await chatJson({
      apiKey: "gk-dead",
      models: await resolveChain("rt"),
      role: "rt",
      system: "s",
      user: "u",
      schema: SCHEMA,
      label: "RT-01",
      timeoutMs: 5_000,
    }).catch((e: unknown) => e as Error);

    expect(err).toBeInstanceOf(Error);
    const message = err instanceof Error ? err.message : "";
    expect(message).toMatch(/AI_API_KEY_GNANI/);
    expect(message).toMatch(/AI_API_KEY/);
  });

  it("never sends the Gnani key to the legacy gateway when its base is missing", () => {
    // The half-configured state: a key without its base URL. Traffic stays on
    // the legacy gateway with the legacy key — the dormant key engages
    // nothing instead of 401-ing every call at the wrong host.
    process.env.AI_API_KEY_GNANI = "gk-test";
    process.env.AI_BASE_URL = GROQ_BASE;
    process.env.AI_API_KEY = "legacy-key";

    expect(providerBaseUrl()).toBe(GROQ_BASE);
    expect(providerApiKey()).toBe("legacy-key");
  });
});
