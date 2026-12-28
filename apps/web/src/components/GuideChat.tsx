"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";

/**
 * The Orpe widget: the app-guide bot aboard every page ("Ask Orpe").
 *
 * The bot has two still poses, swapped by state:
 *   rest     — resting/smiling pose: sit at the lower corner as the launcher,
 *              and greet inside the panel ("Hi! I'm Orpe…")
 *   thinking — chin-on-hand pose while an answer is being prepared
 * (voice capture and speak-back are unchanged; see notes below.)
 *
 *   typed enter  -> POST /api/chat/guide {message, history, speak}
 *   mic held     -> client-side WAV capture (Gnani STT serves WAV; browsers'
 *                   MediaRecorder only offers webm/opus or mp4, neither on
 *                   every desktop, so the clip is encoded here instead)
 *   speak-back   -> server Gnani TTS when the key's scope serves it ({tts}),
 *                   else the browser's own speech synthesis
 *
 * No auth, no engine imports, one small serverless call per turn — this is a
 * path-finder, not a scanner.
 */

interface GuideTurn {
  role: "user" | "assistant";
  /** Stable key while the array slides under MAX_HISTORY. */
  id: number;
  content: string;
  links?: string[];
}

const MAX_HISTORY = 8;
const SPEAK_PREF_KEY = "orpe-guide-speak";

/** Orpe's guide character: the Metalforge ghost, used for both poses. */
const BOT_REST = "/bot/ghost.png";
const BOT_THINKING = "/bot/ghost.png";
/** The launcher uses the ghost's native glide/turn loop from Metalforge. */
const BOT_ANIM = "/bot/ghost-anim.png";

/* Resting launcher ghost, traced from the 88px still and drawn inline as SVG.
   The old bitmap mounted with the chat widget after the page settled and
   became the phone's Largest Contentful Paint element at ~2.5s; inline SVG
   paints with the button, stays crisp at every DPR, and never wins LCP. The
   APNG swaps in on hover/focus. */
const GHOST_OUTER_D =
  "M38.1 8.5C39.6 8.4 41.1 8.4 42.5 8.5C43.9 8.6 45.0 8.7 46.6 9.1C48.3 9.6 50.8 10.6 52.3 11.3C53.8 11.9 54.5 12.5 55.6 13.3C56.7 14.0 57.8 14.9 58.9 15.9C59.9 16.9 61.1 18.2 62.0 19.3C62.9 20.3 63.3 20.9 64.0 22.1C64.7 23.3 65.5 25.1 66.0 26.4C66.5 27.6 66.8 28.8 67.0 29.8C67.2 30.8 66.4 29.1 67.4 32.4C68.4 35.6 71.5 44.6 72.9 49.4C74.3 54.1 75.3 58.3 75.9 61.0C76.5 63.8 76.3 64.4 76.4 65.9C76.4 67.4 76.4 68.9 76.3 69.9C76.1 70.9 75.7 71.3 75.3 71.8C74.8 72.3 74.4 72.6 73.8 72.9C73.1 73.1 72.4 73.3 71.3 73.4C70.1 73.4 69.1 73.6 67.0 73.1C64.9 72.6 60.2 70.4 58.4 70.3C56.5 70.1 56.6 71.7 55.9 72.1C55.1 72.6 54.5 72.7 53.9 72.9C53.3 73.0 53.0 73.1 52.3 73.1C51.5 73.1 50.0 72.8 49.4 72.9C48.7 73.0 48.9 73.0 48.4 73.6C47.8 74.3 46.8 76.0 46.0 76.9C45.2 77.8 44.3 78.4 43.4 78.9C42.5 79.4 41.4 79.7 40.5 79.9C39.6 80.0 39.0 79.9 38.3 79.8C37.5 79.6 36.9 79.4 36.3 79.1C35.6 78.8 35.2 78.7 34.3 78.0C33.3 77.3 32.3 76.4 30.8 74.8C29.2 73.1 27.2 70.8 25.1 67.9C23.0 65.0 20.0 60.4 18.1 57.3C16.3 54.1 15.1 51.4 14.1 48.9C13.1 46.3 12.3 44.6 12.0 42.0C11.7 39.4 11.8 36.1 12.1 33.5C12.5 30.9 13.6 28.1 14.3 26.3C14.9 24.4 15.6 23.5 16.3 22.4C16.9 21.3 17.5 20.5 18.1 19.6C18.8 18.8 19.4 18.0 20.3 17.1C21.1 16.3 22.2 15.2 23.3 14.4C24.3 13.5 25.3 12.8 26.5 12.1C27.7 11.4 29.1 10.8 30.4 10.3C31.6 9.8 32.6 9.4 33.9 9.1C35.2 8.8 36.7 8.6 38.1 8.5Z";
const GHOST_FILL_D =
  "M38.3 9.7C39.8 9.6 41.0 9.6 42.5 9.7C43.9 9.8 45.0 9.8 46.8 10.4C48.7 11.0 51.8 12.4 53.6 13.3C55.4 14.3 56.4 15.3 57.5 16.1C58.5 16.9 58.8 17.4 59.6 18.3C60.4 19.2 61.4 20.3 62.2 21.3C62.9 22.3 63.3 22.9 64.0 24.3C64.6 25.8 65.7 28.7 66.0 30.0C66.4 31.4 66.0 31.4 66.3 32.6C66.6 33.7 67.7 35.9 68.0 36.9C68.3 38.0 67.9 37.8 68.2 38.9C68.5 39.9 69.4 41.7 69.9 43.2C70.4 44.8 70.8 47.1 71.1 48.2C71.4 49.2 71.2 47.4 71.9 49.5C72.5 51.6 74.2 58.1 74.8 60.9C75.3 63.6 75.1 64.6 75.1 66.1C75.1 67.5 75.1 68.7 74.9 69.6C74.6 70.4 74.0 70.8 73.5 71.2C73.1 71.5 73.4 71.7 72.3 71.9C71.2 72.1 68.1 72.2 66.9 72.1C65.7 72.0 65.7 71.5 65.0 71.3C64.3 71.1 63.6 71.4 62.7 71.0C61.7 70.7 60.1 69.7 59.3 69.3C58.4 69.0 58.2 68.9 57.6 69.2C56.9 69.5 56.1 70.6 55.3 71.0C54.4 71.5 53.7 71.8 52.6 71.9C51.6 72.0 49.8 71.4 49.0 71.5C48.2 71.6 48.4 71.7 47.9 72.4C47.4 73.0 46.8 74.5 46.0 75.4C45.1 76.3 43.5 77.5 42.6 77.9C41.7 78.4 41.5 78.3 40.5 78.3C39.5 78.3 37.8 78.3 36.6 77.9C35.5 77.5 34.7 76.9 33.5 75.9C32.3 74.9 31.4 74.0 29.6 71.9C27.9 69.8 24.9 65.7 23.1 63.2C21.3 60.6 20.2 58.7 19.0 56.6C17.8 54.5 16.5 51.8 16.0 50.6C15.4 49.4 16.0 49.9 15.8 49.5C15.7 49.1 15.1 48.8 15.0 48.4C14.8 48.0 15.0 47.5 14.9 47.1C14.7 46.7 14.3 46.6 14.1 46.1C14.0 45.7 14.1 44.9 13.9 44.3C13.7 43.7 13.2 43.2 13.0 42.4C12.9 41.6 13.0 40.1 13.0 39.6C13.1 39.1 13.1 39.3 13.4 39.2C13.7 39.2 14.2 39.4 14.6 39.2C15.0 39.0 15.6 38.6 15.8 38.0C16.1 37.4 15.8 36.6 16.0 35.8C16.1 35.1 16.8 34.4 16.9 33.7C17.1 32.9 16.9 31.9 16.8 31.5C16.7 31.0 16.6 31.0 16.3 30.9C16.1 30.8 15.6 30.6 15.3 30.8C15.1 30.9 14.9 31.5 14.6 31.6C14.4 31.7 13.8 32.0 13.9 31.2C14.0 30.5 14.3 28.8 15.1 27.0C16.0 25.2 17.3 22.4 19.0 20.3C20.6 18.3 23.0 16.0 25.0 14.5C27.0 13.0 29.4 12.1 30.8 11.4C32.3 10.7 32.5 10.7 33.7 10.4C35.0 10.1 36.9 9.8 38.3 9.7Z";

function GhostStill() {
  return (
    <svg
      viewBox="0 0 88 88"
      width={88}
      height={88}
      aria-hidden="true"
      focusable="false"
      className="h-[88px] w-[88px] drop-shadow-[0_10px_20px_rgba(0,0,0,0.24)]"
    >
      <defs>
        <linearGradient id="orpe-guide-ghost-fill" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f7f8f6" />
          <stop offset="1" stopColor="#e2e4e1" />
        </linearGradient>
      </defs>
      <path d={GHOST_OUTER_D} fill="#111815" />
      <path d={GHOST_FILL_D} fill="url(#orpe-guide-ghost-fill)" />
      <g fill="#0c0c0c">
        <ellipse cx="15" cy="34.5" rx="4" ry="1.1" transform="rotate(-79.3 15 34.5)" />
        <ellipse cx="22.7" cy="33.5" rx="4.6" ry="2.4" transform="rotate(-77 22.7 33.5)" />
      </g>
    </svg>
  );
}

/**
 * The launcher's ambient speech bubble. One line, typed once when the
 * launcher mounts — it never rotates.
 */
const LAUNCHER_MESSAGE = "Feeling stuck, ask away.";

/** Where the reader parked the launcher, so it stays there next visit. */
const GUIDE_POS_KEY = "orpe-guide-pos";
type GuidePos = { x: number; y: number };

/** Keep the whole launcher on screen, with an 8px breathing margin. */
function clampGuidePos(pos: GuidePos, width: number, height: number): GuidePos {
  const maxX = Math.max(8, window.innerWidth - width - 8);
  const maxY = Math.max(8, window.innerHeight - height - 8);
  return {
    x: Math.min(Math.max(8, pos.x), maxX),
    y: Math.min(Math.max(8, pos.y), maxY),
  };
}

/** Split a recording into PCM16 mono WAV bytes at 16 kHz, in-page. */
async function recordWavClip(
  stream: MediaStream,
  signal: AbortSignal
): Promise<Blob | null> {
  const AudioCtor: typeof AudioContext =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtor) return null;
  const ctx = new AudioCtor();
  const source = ctx.createMediaStreamSource(stream);
  // ScriptProcessorNode is legacy but is the one capture node that needs no
  // async module wiring; capture-only work per 4096 frames is cheap.
  const processor = ctx.createScriptProcessor(4096, 1, 1);
  const chunks: Float32Array[] = [];
  const cleaner = () => {
    processor.disconnect();
    source.disconnect();
    void ctx.close().catch(() => undefined);
    for (const track of stream.getTracks()) track.stop();
  };
  processor.onaudioprocess = (event) => {
    chunks.push(new Float32Array(event.inputBuffer.getChannelData(0)));
  };
  source.connect(processor);
  processor.connect(ctx.destination);
  signal.addEventListener("abort", cleaner, { once: true });
  await new Promise<void>((resolve) => {
    signal.addEventListener("abort", () => resolve(), { once: true });
  });
  if (!signal.aborted) cleaner();
  if (!chunks.length) return null;

  const nativeRate = ctx.sampleRate;
  // Concatenate then linearly resample to 16 kHz — pure speech keeps intact.
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const joined = new Float32Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.length;
  }
  const targetLen = Math.max(1, Math.round((total * 16000) / nativeRate));
  const resampled = new Float32Array(targetLen);
  for (let i = 0; i < targetLen; i++) {
    const t = (i * nativeRate) / 16000;
    const j = Math.floor(t);
    const frac = t - j;
    const a = joined[Math.min(j, total - 1)]!;
    const b = joined[Math.min(j + 1, total - 1)]!;
    resampled[i] = a + (b - a) * frac;
  }
  const wavBuffer = encodeWav(resampled);
  return new Blob([wavBuffer as BlobPart], { type: "audio/wav" });
}

function encodeWav(samples: Float32Array): ArrayBuffer {
  const bytes = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(bytes);
  const ascii = (at: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(at + i, str.charCodeAt(i));
  };
  ascii(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  ascii(8, "WAVE");
  ascii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, 16000, true);
  view.setUint32(28, 16000 * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, samples.length * 2, true);
  let at = 44;
  for (let i = 0; i < samples.length; i++, at += 2) {
    const s = Math.max(-1, Math.min(1, samples[i]!));
    view.setInt16(at, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return bytes;
}

function speakReplyEnabled(): boolean {
  try {
    return localStorage.getItem(SPEAK_PREF_KEY) === "1";
  } catch {
    return false;
  }
}

function browserSpeak(text: string): void {
  if (typeof speechSynthesis === "undefined") return;
  try {
    const utter = new SpeechSynthesisUtterance(text.slice(0, 400));
    utter.rate = 1.05;
    speechSynthesis.cancel();
    speechSynthesis.speak(utter);
  } catch {
    /* a muted tab or a strict profile — the text answer is on screen anyway */
  }
}

/**
 * Word tokens with their trailing whitespace preserved, so the typewriter
 * keeps the reply's own line breaks and emoji spacing intact.
 */
function splitTokens(text: string): string[] {
  return text.match(/\S+\s*/g) ?? [text];
}

/** The cadence of a real-time generation: brisk across a phrase, a beat at a
 * sentence's close. Reduced-motion callers skip the pauses entirely. */
function tokenPause(token: string): number {
  if (/[.!?…]\s*$/.test(token)) return 130;
  if (/[,;:—]\s*$/.test(token)) return 55;
  return 18;
}

export default function GuideChat() {
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<GuideTurn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [speakPref, setSpeakPref] = useState(false);
  const [recording, setRecording] = useState(false);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [bubbleText, setBubbleText] = useState("");
  /* The launcher is draggable: `pos` is viewport coordinates once the reader
     has moved it (or a previous visit saved one), null while it sits in its
     default corner. */
  const [pos, setPos] = useState<GuidePos | null>(null);
  const [dragging, setDragging] = useState(false);
  const [animateBot, setAnimateBot] = useState(false);
  /* The launcher is fixed to the bottom-right corner — the same corner the
     footer's social row lives in. Lift it while that row is on screen so the
     widget never sits on top of the links it is meant to sit beside. */
  const [footerRowVisible, setFooterRowVisible] = useState(false);
  const posRef = useRef<GuidePos | null>(null);
  const dragRef = useRef<{ px: number; py: number; x: number; y: number; w: number; h: number } | null>(null);
  const movedRef = useRef(false);
  const launcherRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const turnIdRef = useRef(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setSpeakPref(speakReplyEnabled());
  }, []);

  useEffect(() => {
    const row = document.querySelector(".orpe-footer-bottom");
    if (!row || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      setFooterRowVisible(entries[0]?.isIntersecting ?? false);
    });
    io.observe(row);
    return () => io.disconnect();
  }, []);
  /* The 700 KB APNG is ambient decoration; it has no business competing with
     the hero copy on first paint. Show the inline SVG rest pose, and swap the
     native loop in only when a pointer or keyboard focus reaches the launcher.
     Reduced-motion users and phones keep the SVG pose: on a tall screen the
     loop is pure weight with nowhere to glide. */
  const showAnimatedBot = useCallback(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    if (
      window.matchMedia?.(
        "(max-width: 790px), (max-width: 1100px) and (orientation: portrait)"
      ).matches
    ) {
      return;
    }
    setAnimateBot(true);
  }, []);
  // Restore where the bot was dropped last visit — clamped, since the window
  // may have been a different size then.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(GUIDE_POS_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as Partial<GuidePos>;
      if (typeof saved.x !== "number" || typeof saved.y !== "number") return;
      const el = launcherRef.current;
      const next = clampGuidePos(
        { x: saved.x, y: saved.y },
        el?.offsetWidth ?? 88,
        el?.offsetHeight ?? 88
      );
      posRef.current = next;
      setPos(next);
    } catch {
      /* private mode or a corrupt entry — the default corner still works */
    }
  }, []);
  // The launcher's ambient bubble types its one line out once, then stays.
  useEffect(() => {
    let cancelled = false;
    const tokens = splitTokens(LAUNCHER_MESSAGE);
    let shown = tokens[0] ?? "";
    setBubbleText(shown);
    (async () => {
      const reducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
      for (const token of tokens.slice(1)) {
        if (!reducedMotion) {
          await new Promise<void>((resolve) => setTimeout(resolve, tokenPause(token)));
        }
        if (cancelled) return;
        shown += token;
        setBubbleText(shown);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);
  useEffect(() => {
    scrollToRow(scrollRef.current);
  }, [turns.length, busy]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const push = useCallback((turn: Omit<GuideTurn, "id">): number => {
    // Ids only ever grow, so a typing turn stays addressable even after
    // older turns slide out of the history window.
    const id = ++turnIdRef.current;
    setTurns((prev) => [...prev.slice(-MAX_HISTORY), { ...turn, id }]);
    return id;
  }, []);

  /**
   * ChatGPT-feel: the full answer arrives in one body, and the widget plays
   * it back token by token so Orpe reads as composing out loud. The link
   * chips land only once the words are all out. Reduced-motion users get
   * the whole reply at once — the thinking pose and dots already did the
   * "waiting" work.
   */
  const typeReply = useCallback(
    async (id: number, tokens: string[], links: string[] | undefined) => {
      const reducedMotion =
        typeof window !== "undefined" &&
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
      let shown = "";
      for (const token of tokens) {
        shown += token;
        setTurns((prev) => prev.map((t) => (t.id === id ? { ...t, content: shown } : t)));
        scrollToRow(scrollRef.current);
        if (!reducedMotion) {
          await new Promise<void>((resolve) => setTimeout(resolve, tokenPause(token)));
        }
      }
      if (links && links.length > 0) {
        setTurns((prev) => prev.map((t) => (t.id === id ? { ...t, links } : t)));
      }
    },
    [],
  );

  const ask = useCallback(
    async (question: string) => {
      if (!question.trim() || busy) return;
      setError("");
      setBusy(true);
      push({ role: "user", content: question });
      const controller = new AbortController();
      abortRef.current?.abort();
      abortRef.current = controller;
      try {
        const history = turns
          .slice(-6)
          .map(({ role, content }) => ({ role, content: content.slice(0, 400) }));
        const speak = speakPref;
        const res = await fetch("/api/chat/guide", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: question, history, speak }),
          signal: controller.signal,
        });
        const body = (await res.json().catch(() => ({}))) as {
          reply?: string;
          links?: string[];
          error?: string;
          tts?: { mimetype: string | null; audio?: string; note?: string };
        };
        if (!res.ok || !body.reply) {
          setError(body.error || "The guide had a hiccup — try again.");
          return;
        }
        const tokens = splitTokens(body.reply);
        // Show the first token at once, then type the rest at human cadence.
        const replyId = push({ role: "assistant", content: tokens[0] ?? body.reply });
        void typeReply(replyId, tokens.slice(1), body.links);
        if (!speak) return;
        if (body.tts?.audio) {
          const audio = new Audio(`data:${body.tts.mimetype};base64,${body.tts.audio}`);
          audio.onplay = () => setAudioPlaying(true);
          audio.onended = audio.onerror = () => setAudioPlaying(false);
          await audio.play().catch(() => browserSpeak(body.reply!));
        } else {
          browserSpeak(body.reply);
        }
      } catch (err) {
        if ((err as Error)?.name !== "AbortError") {
          setError("The guide is unreachable — check the connection and try again.");
        }
      } finally {
        setBusy(false);
      }
    },
    [busy, push, speakPref, turns, typeReply]
  );

  const startMic = useCallback(async () => {
    if (recording) {
      abortRef.current?.abort();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const controller = new AbortController();
      abortRef.current = controller;
      setRecording(true);
      const clip = await recordWavClip(stream, controller.signal);
      setRecording(false);
      if (clip) {
        setError("");
        const form = new FormData();
        form.append("audio", clip, "orpe-guide.wav");
        if (speakPref) form.append("speak", "1");
        setBusy(true);
        try {
          const res = await fetch("/api/chat/guide", { method: "POST", body: form });
          const body = (await res.json().catch(() => ({}))) as {
            reply?: string;
            links?: string[];
            transcript?: string;
            error?: string;
            tts?: { mimetype: string; audio: string };
          };
          if (!res.ok || !body.reply) {
            setError(body.error || "Voice input failed — type your question instead.");
            return;
          }
          push({ role: "user", content: body.transcript || "(voice question)" });
          const tokens = splitTokens(body.reply);
          const replyId = push({ role: "assistant", content: tokens[0] ?? body.reply });
          void typeReply(replyId, tokens.slice(1), body.links);
          if (body.tts?.audio && speakPref) {
            const audio = new Audio(`data:${body.tts.mimetype};base64,${body.tts.audio}`);
            await audio.play().catch(() => browserSpeak(body.reply!));
          } else if (speakPref) {
            browserSpeak(body.reply);
          }
        } catch {
          setError("Voice input failed — type your question instead.");
        } finally {
          setBusy(false);
        }
      }
    } catch {
      setRecording(false);
      setError("Microphone access is blocked in this browser — type your question instead.");
    }
  }, [push, recording, speakPref, typeReply]);

  const toggleSpeakPref = useCallback(() => {
    const next = !speakPref;
    setSpeakPref(next);
    try {
      localStorage.setItem(SPEAK_PREF_KEY, next ? "1" : "0");
    } catch {
      /* private mode — the preference just does not persist, harmless */
    }
  }, [speakPref]);

  /* Drag the launcher anywhere. A few pixels of travel count as a drag and
     swallow the click, so a plain tap still opens the chat. Move/up live on
     the window so the bot keeps following the pointer past the widget's own
     edges. */
  const startDrag = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const el = launcherRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    dragRef.current = {
      px: e.clientX,
      py: e.clientY,
      x: rect.left,
      y: rect.top,
      w: rect.width,
      h: rect.height,
    };
    movedRef.current = false;
    setDragging(true);
  }, []);

  const endDrag = useCallback(() => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setDragging(false);
    const next = posRef.current;
    if (movedRef.current && next) {
      try {
        localStorage.setItem(GUIDE_POS_KEY, JSON.stringify(next));
      } catch {
        /* not persisted, but it stays put for this visit */
      }
      // Let this pointer's click pass through the guard, then reset it.
      window.setTimeout(() => {
        movedRef.current = false;
      }, 0);
    }
  }, []);

  useEffect(() => {
    if (!dragging) return;
    const onMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const dx = e.clientX - d.px;
      const dy = e.clientY - d.py;
      if (!movedRef.current && Math.abs(dx) + Math.abs(dy) < 4) return;
      movedRef.current = true;
      const next = clampGuidePos({ x: d.x + dx, y: d.y + dy }, d.w, d.h);
      posRef.current = next;
      setPos(next);
    };
    // The release can land anywhere once a real drag starts; the element's
    // own pointer-up covers the fast tap that ends before this effect runs.
    const onUp = () => endDrag();
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [dragging, endDrag]);

  const posStyle: CSSProperties | undefined = pos
    ? { left: pos.x, top: pos.y, right: "auto", bottom: "auto" }
    : undefined;
  /* The speech bubble lives to the bot's left; near that edge it flips right
     — but only when the right side actually has room for it. */
  const bubbleOnRight =
    pos !== null &&
    pos.x < 300 &&
    typeof window !== "undefined" &&
    window.innerWidth - pos.x - 88 - 12 >= 288;

  if (!open) {
    return (
      <div
        ref={launcherRef}
        style={posStyle}
        className={`fixed right-4 z-50 touch-none select-none transition-[bottom] duration-300 ease-out motion-reduce:transition-none sm:right-6 ${
          footerRowVisible ? "bottom-40" : "bottom-4 sm:bottom-6"
        } ${dragging ? "cursor-grabbing" : "cursor-grab"}`}
        data-role="guide-chat"
        onPointerDown={startDrag}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onDragStart={(e) => e.preventDefault()}
      >
        {/* Ambient bubble, parked beside the bot and moving with it. Decorative
            (aria-hidden) — the button's own label already names the widget.
            Hidden mid-drag so the reader can see where it lands; the tail
            flips to whichever side faces the bot. */}
        {!dragging && (
          <div
            className={`absolute bottom-8 ${bubbleOnRight ? "left-full ml-3" : "right-full mr-3"}`}
            aria-hidden="true"
          >
            {bubbleText && (
              <div className="orpe-bubble-in relative w-max max-w-72 rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 text-sm font-medium text-neutral-700 shadow-sm">
                {bubbleText}
                <span
                  className={`absolute top-1/2 h-2.5 w-2.5 -translate-y-1/2 rotate-45 rounded-[2px] border-neutral-300 bg-white ${
                    bubbleOnRight
                      ? "left-[-5px] border-l border-b"
                      : "right-[-5px] border-r border-b"
                  }`}
                />
              </div>
            )}
          </div>
        )}
        <button
          type="button"
          onClick={() => {
            if (movedRef.current) {
              movedRef.current = false;
              return;
            }
            setOpen(true);
          }}
          aria-label="Ask Orpe — open the guide chat"
          title="Ask Orpe — drag me anywhere"
          onPointerEnter={showAnimatedBot}
          onFocus={showAnimatedBot}
          className="block rounded-full transition duration-200 hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-2"
        >
          {animateBot ? (
            <Image
              src={BOT_ANIM}
              alt=""
              width={88}
              height={88}
              unoptimized
              priority
              draggable={false}
              className="h-[88px] w-[88px] drop-shadow-[0_10px_20px_rgba(0,0,0,0.24)]"
            />
          ) : (
            <GhostStill />
          )}
          <span className="sr-only">Ask Orpe</span>
        </button>
      </div>
    );
  }

  return (
    <div
      className="fixed right-4 bottom-4 z-50 flex w-[min(92vw,24rem)] flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white/95 shadow-2xl backdrop-blur sm:right-6 sm:bottom-6"
      role="dialog"
      aria-label="Ask Orpe guide chat"
      data-role="guide-chat-open"
    >
      <div className="flex items-center justify-between border-b border-neutral-200 bg-neutral-900 px-4 py-3 text-white">
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Image
            src={BOT_REST}
            alt=""
            width={24}
            height={24}
            unoptimized
            className="h-6 w-6"
          />
          Ask Orpe
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={toggleSpeakPref}
            aria-pressed={speakPref}
            aria-label={speakPref ? "Turn spoken replies off" : "Speak the guide's replies aloud"}
            title={speakPref ? "Spoken replies: on" : "Spoken replies: off"}
            className={`rounded-md p-1.5 transition ${speakPref ? "bg-white/20" : "opacity-60 hover:opacity-100"}`}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M11 5L6 9H2v6h4l5 4V5z" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            {audioPlaying && <span className="sr-only">playing</span>}
          </button>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close the guide chat"
            className="rounded-md p-1.5 opacity-70 transition hover:opacity-100"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path d="M18 6L6 18M6 6l12 12" strokeLinecap="round" />
            </svg>
          </button>
        </div>
      </div>

      <div ref={scrollRef} className="flex max-h-[55vh] flex-col gap-2 overflow-y-auto px-4 py-3" aria-live="polite">
        {turns.length === 0 && (
          <div className="flex items-start gap-3 py-1">
            <Image
              src={BOT_REST}
              alt="Orpe, the guide bot, smiling at rest"
              width={96}
              height={96}
              unoptimized
              className="h-24 w-24 shrink-0"
            />
            <div className="rounded-2xl rounded-tl-sm border border-neutral-200 bg-white px-3 py-2 text-sm leading-relaxed text-neutral-700 shadow-sm">
              <p className="font-medium text-neutral-900">Hey, I&apos;m Orpe. What&apos;s up?</p>
              <p className="mt-1">
                Ask me what this app does, where the demo lives, how a scan works, or what a plan
                gets you. Hold <span aria-hidden="true">🎙</span> and just talk if typing&apos;s a hassle.
              </p>
            </div>
          </div>
        )}
        {turns.map((turn) => (
          <div key={turn.id} className={turn.role === "user" ? "text-right" : ""}>
            <div
              className={`inline-block max-w-[90%] rounded-xl px-3 py-2 text-sm leading-relaxed ${
                turn.role === "user"
                  ? "bg-neutral-900 text-white"
                  : "border border-neutral-200 bg-white text-neutral-900"
              }`}
            >
              {turn.content}
            </div>
            {turn.role === "assistant" && turn.links && turn.links.length > 0 && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {turn.links.map((href) => (
                  <a
                    key={href}
                    href={href}
                    onClick={() => setOpen(false)}
                    className="rounded-full border border-neutral-200 px-2.5 py-1 text-xs font-medium text-neutral-700 transition hover:border-neutral-900 hover:text-neutral-900"
                  >
                    {href}
                  </a>
                ))}
              </div>
            )}
          </div>
        ))}
        {busy && (
          <div className="flex items-center gap-2">
            <Image
              src={BOT_THINKING}
              alt="Orpe thinking"
              width={44}
              height={44}
              unoptimized
              className="h-11 w-11 shrink-0"
            />
            {recording ? (
              <span className="text-xs text-neutral-500" aria-live="polite">
                Listening…
              </span>
            ) : (
              <span
                className="flex items-center gap-1.5 text-xs text-neutral-500"
                aria-label="Thinking"
                aria-live="polite"
              >
                Thinking
                <span className="flex items-baseline gap-[3px]" aria-hidden="true">
                  <span className="orpe-think-dot" />
                  <span className="orpe-think-dot" style={{ animationDelay: "150ms" }} />
                  <span className="orpe-think-dot" style={{ animationDelay: "300ms" }} />
                </span>
              </span>
            )}
          </div>
        )}
        {error && <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-800">{error}</div>}
      </div>

      <form
        className="flex items-center gap-2 border-t border-neutral-200 px-3 py-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(draft);
          setDraft("");
        }}
      >
        <button
          type="button"
          onClick={() => void startMic()}
          aria-label={recording ? "Stop recording" : "Record a voice question"}
          aria-pressed={recording}
          className={`shrink-0 rounded-lg border p-2 transition ${
            recording ? "border-red-300 bg-red-100 text-red-700" : "border-neutral-200 text-neutral-600 hover:text-neutral-900"
          }`}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <rect x="9" y="3" width="6" height="11" rx="3" />
            <path d="M5 11a7 7 0 0 0 14 0M12 18v3" strokeLinecap="round" />
          </svg>
        </button>
        <input
          ref={inputRef}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder={recording ? "listening…" : "What can this app do?"}
          aria-label="Ask the guide a question"
          maxLength={600}
          className="min-w-0 flex-1 rounded-lg border border-neutral-200 px-3 py-2 text-sm outline-none transition focus:border-neutral-900"
        />
        <button
          type="submit"
          disabled={!draft.trim() || busy}
          aria-label="Send the question"
          className="shrink-0 rounded-lg bg-neutral-900 px-3 py-2 text-sm font-semibold text-white transition hover:bg-neutral-700 disabled:opacity-40"
        >
          Send
        </button>
      </form>
    </div>
  );
}

function scrollToRow(el: HTMLElement | null): void {
  if (el) el.scrollTop = el.scrollHeight;
}
