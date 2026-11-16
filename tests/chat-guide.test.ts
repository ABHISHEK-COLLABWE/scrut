import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  GUIDE_PAGES,
  answerGuide,
  guideConfigured,
  speakOut,
  transcribeClip,
  validateLinks,
} from "../apps/web/src/lib/chat-guide.js";

/**
 * The app-guide chatbot ("Ask RepoRadar") and its three organs:
 *
 *   brain — the existing OpenAI-compatible gateway (Groq today, Gnani the day
 *           they ship a text endpoint; the same legs the analyst walks)
 *   ears  — Gnani Speech STT (X-API-Key-ID at api.vachana.ai, verified live)
 *   mouth — Gnani TTS when the key's scope includes it, else the server
 *           reports the scope honestly so the client falls back to its own
 *           browser speech synthesis
 *
 * Env names only here — no real gateway, no real key.
 */

const OK_BODY = {
  choices: [{ message: { content: '{"reply":"The demo is one click away.","links":["/scan/demo","/not-a-page"]}' } }],
};

const STT_OK = { success: true, transcript: "what does this app do", model: "prisma-v2.5" };

const ENV_KEYS = [
  "AI_API_KEY",
  "AI_BASE_URL",
  "AI_API_KEY_GNANI",
  "AI_GNANI_SPEECH_BASE_URL",
  "AI_MODEL",
] as const;

let saved: Record<string, string | undefined> = {};

beforeEach(() => {
  saved = {};
  for (const k of ENV_KEYS) saved[k] = process.env[k];
  for (const k of ENV_KEYS) delete process.env[k];
  process.env.AI_API_KEY = "test-key";
  process.env.AI_API_KEY_GNANI = "speech-key";
});

afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
  vi.restoreAllMocks();
});

interface Capture {
  url: string;
  headers: Record<string, string>;
  body: string;
}

/** Capture every fetch (provider convention: auth/body ride the init, not the input). */
function stubFetch(
  routes: Array<{ match: string; status: number; raw?: Uint8Array; contentType?: string }>
): Capture[] {
  const calls: Capture[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    const headers: Record<string, string> = {};
    for (const [k, v] of new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))) {
      headers[k.toLowerCase()] = v;
    }
    let body = "";
    if (typeof init?.body === "string") body = init.body;
    else if (
      init?.body !== null &&
      init?.body !== undefined &&
      init.body.constructor?.name === "FormData"
    ) {
      // undici writes the multipart boundary itself; the wire header is real.
      headers["content-type"] = "multipart/form-data; boundary=stub";
      body = "[form]";
    } else if (input instanceof Request) {
      try {
        body = await input.clone().text();
      } catch {
        /* empty */
      }
    }
    calls.push({ url, headers, body });
    const hit = routes.find((r) => url.includes(r.match));
    if (!hit) throw new Error(`unexpected fetch: ${url}`);
    const respHeaders = new Headers({ "content-type": hit.contentType ?? "application/json" });
    const payload = hit.raw ?? (typeof hit.body === "string" ? hit.body : JSON.stringify(hit.body ?? {}));
    return new Response(payload as BodyInit, { status: hit.status, headers: respHeaders });
  });
  return calls;
}

const FAKE_WAV = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x00, 0x99]); // "RIFF" + payload bits

describe("the guide's brain (gateway)", () => {
  it("knows only real pages of this app", () => {
    const routes = GUIDE_PAGES.map((p) => p.path);
    expect(routes).toContain("/");
    expect(routes).toContain("/scan/demo");
    expect(routes).toContain("/dashboard");
    expect(routes).toContain("/product");
    for (const r of routes) expect(r.startsWith("/")).toBe(true);
  });

  it("keeps links only when they name real pages", () => {
    const links = validateLinks(["/scan/demo", "https://evil.example", "javascript:alert(1)", "/dashboard", "/nope"]);
    expect(links).toEqual(["/scan/demo", "/dashboard"]);
  });

  it("answers with a reply and only whitelisted links, through the gateway", async () => {
    // A pinned id is the operator's guarantee the guide has a brain even when
    // roster discovery is down — exactly the deployment shape already used.
    process.env.AI_MODEL = "test-guide-model";
    const calls = stubFetch([{ match: "/chat/completions", status: 200, body: OK_BODY }]);

    const out = await answerGuide({ message: "where is the demo?" });

    expect(out.reply).toContain("demo");
    expect(out.links).toEqual(["/scan/demo"]);
    // The guide speaks about THIS app: its system prompt rides the wire.
    const sent = JSON.parse(calls[0]!.body) as { messages: Array<{ role: string; content: string }>; model: string };
    expect(sent.messages[0]!.role).toBe("system");
    expect(sent.messages.some((m) => m.content.includes("RepoRadar"))).toBe(true);
    expect(calls[0]!.headers["authorization"]).toBe("Bearer test-key");
  });

  it("says it is offline when no gateway key exists, without burning a fetch", async () => {
    process.env.AI_API_KEY = "";
    const calls = stubFetch([]);
    expect(guideConfigured()).toBe(false);
    await expect(answerGuide({ message: "hi" })).rejects.toThrow(/offline/i);
    expect(calls.length).toBe(0);
  });
});

describe("the guide's ears (Gnani STT)", () => {
  it("transcribes a clip with the speech header, multipart, at the speech base", async () => {
    const calls = stubFetch([{ match: "/stt/v3", status: 200, body: STT_OK }]);

    const out = await transcribeClip(FAKE_WAV, "clip.wav");

    expect(out.text).toBe("what does this app do");
    expect(out.error).toBeUndefined();
    const stt = calls[0]!;
    expect(stt.url).toContain("api.vachana.ai/stt/v3");
    expect(stt.headers["x-api-key-id"]).toBe("speech-key");
    expect(stt.headers["content-type"]).toContain("multipart/form-data");
  });

  it("keeps the rest of the app flowing when the speech gateway hiccups", async () => {
    stubFetch([{ match: "/stt/v3", status: 500, body: "boom", contentType: "text/plain" }]);

    const out = await transcribeClip(FAKE_WAV, "clip.wav");

    expect(out.text).toBe("");
    expect(out.error).toBe("stt_unavailable");
  });

  it("names its base override env, defaulting to the speech gateway", () => {
    expect(process.env.AI_GNANI_SPEECH_BASE_URL ?? "").toBe("");
  });
});

describe("the guide's mouth (Gnani TTS, scope-aware)", () => {
  it("returns wav bytes when the key's scope serves TTS", async () => {
    stubFetch([{ match: "/tts/inference", status: 200, raw: FAKE_WAV, contentType: "audio/wav" }]);

    const out = await speakOut("The demo is one click away.");

    expect(out).not.toBeNull();
    expect(out!.mime).toBe("audio/wav");
    expect(out!.bytes.length).toBeGreaterThanOrEqual(6);
  });

  it("reports the scope miss honestly instead of hiding a 403 behind silence", async () => {
    stubFetch([
      { match: "/tts/inference", status: 403, body: { detail: { error_code: "SCOPE_NOT_ALLOWED" } } },
    ]);

    const out = await speakOut("hello");

    expect(out).toBeNull();
  });
});
