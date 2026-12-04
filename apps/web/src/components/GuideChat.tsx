"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";

/**
 * The Scrut widget: the app-guide bot aboard every page ("Ask Scrut").
 *
 * The bot has two still poses, swapped by state:
 *   rest     — resting/smiling pose: sit at the lower corner as the launcher,
 *              and greet inside the panel ("Hi! I'm Scrut…")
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
const SPEAK_PREF_KEY = "scrut-guide-speak";

/** Scrut's guide character: the Metalforge ghost, used for both poses. */
const BOT_REST = "/bot/ghost.png";
const BOT_THINKING = "/bot/ghost.png";
/** The launcher uses the ghost's native glide/turn loop from Metalforge. */
const BOT_ANIM = "/bot/ghost-anim.png";
/** 5.8 KB first-paint pose; the 700 KB APNG swaps in on hover/focus. */
const BOT_STILL = "/bot/ghost-still.png";

/**
 * The launcher's ambient speech bubble. One line, typed once when the
 * launcher mounts — it never rotates.
 */
const LAUNCHER_MESSAGE = "Feeling stuck, ask away.";

/** Where the reader parked the launcher, so it stays there next visit. */
const GUIDE_POS_KEY = "scrut-guide-pos";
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
    const row = document.querySelector(".scrut-footer-bottom");
    if (!row || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      setFooterRowVisible(entries[0]?.isIntersecting ?? false);
    });
    io.observe(row);
    return () => io.disconnect();
  }, []);
  /* The 700 KB APNG is ambient decoration; it has no business competing with
     the hero copy on first paint. Show the 5.8 KB still, and swap the native
     loop in only when a pointer or keyboard focus reaches the launcher.
     Reduced-motion users and phones keep the still: on a tall screen the loop
     is pure weight with nowhere to glide. */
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
   * it back token by token so Scrut reads as composing out loud. The link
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
        form.append("audio", clip, "scrut-guide.wav");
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
              <div className="scrut-bubble-in relative w-max max-w-72 rounded-xl border border-neutral-300 bg-white px-3.5 py-2.5 text-sm font-medium text-neutral-700 shadow-sm">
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
          aria-label="Ask Scrut — open the guide chat"
          title="Ask Scrut — drag me anywhere"
          onPointerEnter={showAnimatedBot}
          onFocus={showAnimatedBot}
          className="block rounded-full transition duration-200 hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-2"
        >
          <Image
            src={animateBot ? BOT_ANIM : BOT_STILL}
            alt=""
            width={88}
            height={88}
            unoptimized
            priority
            draggable={false}
            className="h-[88px] w-[88px] drop-shadow-[0_10px_20px_rgba(0,0,0,0.24)]"
          />
          <span className="sr-only">Ask Scrut</span>
        </button>
      </div>
    );
  }

  return (
    <div
      className="fixed right-4 bottom-4 z-50 flex w-[min(92vw,24rem)] flex-col overflow-hidden rounded-2xl border border-neutral-200 bg-white/95 shadow-2xl backdrop-blur sm:right-6 sm:bottom-6"
      role="dialog"
      aria-label="Ask Scrut guide chat"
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
          Ask Scrut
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
              alt="Scrut, the guide bot, smiling at rest"
              width={96}
              height={96}
              unoptimized
              className="h-24 w-24 shrink-0"
            />
            <div className="rounded-2xl rounded-tl-sm border border-neutral-200 bg-white px-3 py-2 text-sm leading-relaxed text-neutral-700 shadow-sm">
              <p className="font-medium text-neutral-900">Hey, I&apos;m Scrut. What&apos;s up?</p>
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
              alt="Scrut thinking"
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
                  <span className="scrut-think-dot" />
                  <span className="scrut-think-dot" style={{ animationDelay: "150ms" }} />
                  <span className="scrut-think-dot" style={{ animationDelay: "300ms" }} />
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
