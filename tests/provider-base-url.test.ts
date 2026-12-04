import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  gnaniApiKey,
  gnaniBaseUrl,
  providerApiKey,
  providerBaseUrl,
} from "../packages/analyst/src/provider.js";

/**
 * The gateway contract, pinned.
 *
 * A base URL and a key travel together: sending OpenRouter's key to Groq (or
 * Groq's key to OpenRouter) is a 401 on every model, and the scan then degrades
 * to offline heuristics while still rendering a report. That failure is silent
 * in the product, so the resolution rules are tested here instead.
 *
 * The OpenRouter cases exist because its API root is `/api/v1`, not `/v1`:
 * an operator pasting `https://openrouter.ai` used to get `…/v1`, which is a
 * 404 indistinguishable from a revoked key.
 */

const KEYS = [
  "AI_BASE_URL",
  "AI_API_KEY",
  "AI_GNANI_BASE_URL",
  "AI_API_KEY_GNANI",
  "OPENROUTER_API_KEY",
] as const;

let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved = {};
  for (const k of KEYS) {
    saved[k] = process.env[k];
    delete process.env[k];
  }
});

afterEach(() => {
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

describe("providerBaseUrl", () => {
  it("falls back to the Groq host when nothing is configured", () => {
    expect(providerBaseUrl()).toBe("https://api.groq.com/openai/v1");
  });

  it("leaves an explicit /v1 base untouched", () => {
    process.env.AI_BASE_URL = "https://openrouter.ai/api/v1";
    expect(providerBaseUrl()).toBe("https://openrouter.ai/api/v1");
  });

  it("expands a pasted OpenRouter origin to its real API root", () => {
    process.env.AI_BASE_URL = "https://openrouter.ai";
    expect(providerBaseUrl()).toBe("https://openrouter.ai/api/v1");
  });

  it("tolerates a trailing slash on the OpenRouter origin", () => {
    process.env.AI_BASE_URL = "https://openrouter.ai/";
    expect(providerBaseUrl()).toBe("https://openrouter.ai/api/v1");
  });

  it("does not double the /api segment", () => {
    process.env.AI_BASE_URL = "https://openrouter.ai/api";
    expect(providerBaseUrl()).toBe("https://openrouter.ai/api/v1");
  });

  it("appends /v1 to a host-mounted path for other providers", () => {
    process.env.AI_BASE_URL = "https://api.groq.com/openai";
    expect(providerBaseUrl()).toBe("https://api.groq.com/openai/v1");
  });

  it("prefers the primary gateway when its base is set", () => {
    process.env.AI_BASE_URL = "https://api.groq.com/openai/v1";
    process.env.AI_GNANI_BASE_URL = "https://openrouter.ai";
    expect(gnaniBaseUrl()).toBe("https://openrouter.ai/api/v1");
    expect(providerBaseUrl()).toBe("https://openrouter.ai/api/v1");
  });
});

describe("providerApiKey", () => {
  it("uses the legacy key when no primary gateway is configured", () => {
    process.env.AI_API_KEY = "sk-or-v1-legacy";
    expect(providerApiKey()).toBe("sk-or-v1-legacy");
  });

  it("keeps a Gnani key off the legacy host", () => {
    // A key configured without its base must engage nothing: sending it to the
    // legacy host would 401 every call.
    process.env.AI_API_KEY_GNANI = "vach_primary";
    process.env.AI_API_KEY = "sk-or-v1-legacy";
    expect(gnaniBaseUrl()).toBe("");
    expect(providerApiKey()).toBe("sk-or-v1-legacy");
  });

  it("pairs the primary base with the primary key", () => {
    process.env.AI_GNANI_BASE_URL = "https://openrouter.ai";
    process.env.AI_API_KEY_GNANI = "sk-or-v1-primary";
    process.env.AI_API_KEY = "sk-or-v1-legacy";
    expect(gnaniApiKey()).toBe("sk-or-v1-primary");
    expect(providerApiKey()).toBe("sk-or-v1-primary");
  });

  it("falls back to the legacy key when the primary key is absent", () => {
    process.env.AI_GNANI_BASE_URL = "https://openrouter.ai";
    process.env.AI_API_KEY = "sk-or-v1-legacy";
    expect(providerApiKey()).toBe("sk-or-v1-legacy");
  });

  it("reports no key when the only credential is under an unread name", () => {
    // `OPENROUTER_API_KEY` is not part of this contract. A deployment that sets
    // it and nothing else has no gateway, and the doctor has to be able to say
    // so rather than let the scan run offline while looking configured.
    process.env.OPENROUTER_API_KEY = "sk-or-v1-unread";
    expect(providerApiKey()).toBe("");
  });
});
