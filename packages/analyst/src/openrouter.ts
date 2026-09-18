import { z } from "zod";
import type { AnalystEvent } from "./interface.js";

const API_URL = "https://openrouter.ai/api/v1/chat/completions";

export class OpenRouterError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
    this.name = "OpenRouterError";
  }
}

/**
 * One chat completion with strict JSON contract enforcement.
 * Retries once on invalid JSON after appending a repair instruction.
 */
export async function chatJson<T>(opts: {
  apiKey: string;
  model: string;
  system: string;
  user: string;
  schema: z.ZodType<T>;
  maxTokens?: number;
  signal?: AbortSignal;
  onEvent?: (event: AnalystEvent) => void;
  label: string;
}): Promise<T> {
  const { apiKey, model, system, user, schema, maxTokens = 4000, signal, onEvent, label } = opts;

  const call = async (extraRepair: boolean): Promise<unknown> => {
    const res = await fetch(API_URL, {
      method: "POST",
      signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": process.env.APP_URL ?? "https://vibesec.dev",
        "X-Title": "VibeSec",
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        temperature: 0.2,
        messages: [
          { role: "system", content: extraRepair ? `${system}\n\nCRITICAL: your previous reply was not valid JSON for the requested schema. Reply with ONLY the JSON object.` : system },
          { role: "user", content: user },
        ],
      }),
    });

    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new OpenRouterError(
        `openrouter ${res.status}: ${body.slice(0, 300) || res.statusText}`,
        res.status
      );
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    return extractJson(data.choices?.[0]?.message?.content ?? "");
  };

  let parsed: unknown = await call(false);
  try {
    return schema.parse(parsed);
  } catch (firstError) {
    onEvent?.({
      agent: "SYSTEM",
      level: "warn",
      message: `${label}: model output failed schema validation, retrying once with repair instruction`,
    });
    parsed = await call(true);
    try {
      return schema.parse(parsed);
    } catch (secondError) {
      throw new OpenRouterError(
        `${label}: model JSON did not match schema after repair. ${String(secondError).slice(0, 300)}`
      );
    }
  }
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
