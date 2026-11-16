import { z } from "zod";
import { NextResponse } from "next/server";
import { clientIp, rateLimit, tooMany } from "@/lib/rate-limit";
import { getOwnerId } from "@/lib/auth";
import { arcjetGuard } from "@/lib/arcjet";
import {
  answerGuide,
  guideConfigured,
  speakOut,
  transcribeClip,
  type GuideHistoryTurn,
} from "@/lib/chat-guide";

export const runtime = "nodejs";
// One voice turn = clip STT (≤30s) + a small completion + optional speak-back
// TTS (≤30s); all three reuse deadlines that end well inside this ceiling.
export const maxDuration = 60;

/**
 * The Ask RepoRadar endpoint: one route, two shapes.
 *
 *   JSON      {message, history?, speak?}  -> typed question
 *   multipart (field `audio`, `speak`?)    -> mic clip: Gnani STT -> answer
 *
 * Unauthenticated by design — its whole job is to help people who have NOT
 * signed up yet navigate the app. So this pays for itself in two layers:
 * an edge guard (skipped when no ARCJET_KEY is configured), then a
 * per-identity hourly cap — the Clerk id for signed-in visitors (nothing in
 * the request can forge that), else the ip heuristic — and finally one
 * shared hourly budget the whole fleet draws from: rotating the identity
 * header (provable wherever the platform does not own that header) can mint
 * fresh per-identity buckets, but every minted bucket still pays from the
 * same total, so the model wallet is bounded no matter how the caller
 * behaves. The model call is tiny (400 max tokens) and walks the same
 * provider legs with cooldown fallback as the analyst, so a gateway 429
 * degrades to the fallback gateway instead of an error bubble.
 */

const ChatBodySchema = z.object({
  message: z.string().min(1).max(1200),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().min(1).max(1000),
      })
    )
    .max(8)
    .optional(),
  speak: z.boolean().optional(),
});

const MSGS_PER_HOUR = Number(process.env.GUIDE_MSGS_PER_HOUR) || 40;
/** 30s speech at 16 kHz / 16-bit sits far under this; anything bigger is a slow client or abuse. */
const MAX_CLIP_BYTES = 2_000_000;
/**
 * The fleet-wide hourly ceiling. A header rotation can mint fresh
 * per-identity buckets anywhere the platform does not own the naming header
 * (proven locally: rotating `x-real-ip` produced 45 admitted requests
 * against a 40/hour cap), but every bucket — real or minted — pays from
 * this one shared budget, so the total number of model turns per hour is
 * bounded no matter how the caller behaves. Generous default: real visitors
 * never reach it; the value exists to cap abuse, not to meter humans.
 */
const GUIDE_GLOBAL_MSGS_PER_HOUR = Number(process.env.GUIDE_GLOBAL_MSGS_PER_HOUR) || 600;
const HOUR_MS = 60 * 60 * 1000;

export async function POST(req: Request) {
  const blocked = await arcjetGuard(req);
  if (blocked) return blocked;

  // A signed-in visitor keys on the Clerk id — a value no request header can
  // forge; anonymous visitors fall back to the ip heuristic. The Clerk read
  // degrades to anonymous on any failure: a session lookup blip must not be
  // able to take the public endpoint down, only re-key it.
  const ownerId = await getOwnerId().catch(() => null);
  const rl = rateLimit(`guide:${ownerId ?? clientIp(req)}`, MSGS_PER_HOUR, HOUR_MS);
  if (!rl.ok) return tooMany(rl.retryAfterSec, "The guide needs a minute. Try again shortly.");

  // Every identity bucket draws from one shared hourly budget. Both buckets
  // are charged before any parsing or model spend — the same place real
  // traffic is priced.
  const global = rateLimit("guide:global", GUIDE_GLOBAL_MSGS_PER_HOUR, HOUR_MS);
  if (!global.ok) {
    return tooMany(
      global.retryAfterSec,
      "The guide is at capacity right now — try again in a little while."
    );
  }

  if (!guideConfigured()) {
    // Honest capacity notice, not a crash-shaped 500.
    return NextResponse.json({ error: "The guide is offline on this deployment." }, { status: 503 });
  }

  const ctype = req.headers.get("content-type") ?? "";

  if (ctype.includes("multipart/form-data")) {
    let form: FormData;
    try {
      form = await req.formData();
    } catch {
      return NextResponse.json({ error: "Send the recording as multipart form data." }, { status: 400 });
    }
    const audio = form.get("audio");
    if (!(audio instanceof Blob)) {
      return NextResponse.json({ error: "No recording received." }, { status: 400 });
    }
    if (audio.size > MAX_CLIP_BYTES) {
      return NextResponse.json(
        { error: "That clip is too long — keep it under 30 seconds." },
        { status: 413 }
      );
    }
    const speak = form.get("speak") === "1";
    const heard = await transcribeClip(new Uint8Array(await audio.arrayBuffer()), "clip.wav");
    if (!heard.text) {
      const copy =
        heard.error === "not_configured"
          ? "Voice input isn't set up on this server — type your question instead."
          : heard.error === "stt_scope"
            ? "Voice input isn't enabled for this account yet — type your question instead."
            : heard.error === "empty_transcript"
              ? "I couldn't hear anything in that clip — get a bit closer to the mic and try again."
              : "Voice input is having a moment — try again, or just type.";
      return NextResponse.json({ error: copy }, { status: heard.error === "empty_transcript" ? 400 : 503 });
    }
    return serveTurn(heard.text, [], speak, heard.text);
  }

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return NextResponse.json({ error: "invalid JSON" }, { status: 400 });
  }
  const parsed = ChatBodySchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: "Ask me something about RepoRadar." }, { status: 400 });
  }
  return serveTurn(parsed.data.message, parsed.data.history ?? [], parsed.data.speak ?? false);
}

/** The shared tail: think, (speak), respond — one place, one response shape. */
async function serveTurn(message: string, history: GuideHistoryTurn[], speak: boolean, transcript?: string) {
  let reply: string;
  let links: string[];
  try {
    const out = await answerGuide({ message, history });
    reply = out.reply;
    links = out.links;
  } catch {
    // Offline is answered before this; chatJson terminal failures get their
    // own honest copy — never a stack trace into the visitor's chat window.
    return NextResponse.json({ error: "The guide had a hiccup — one more try usually sorts it." }, { status: 502 });
  }

  let tts: { mimetype: "audio/wav"; audio: string } | { mimetype: null; note: "tts_unavailable" } | undefined;
  if (speak) {
    const clip = await speakOut(reply);
    tts = clip
      ? { mimetype: "audio/wav", audio: Buffer.from(clip.bytes).toString("base64") }
      : { mimetype: null, note: "tts_unavailable" };
  }

  return NextResponse.json({
    ok: true,
    reply,
    links,
    ...(transcript ? { transcript } : {}),
    ...(tts ? { tts } : {}),
  });
}
