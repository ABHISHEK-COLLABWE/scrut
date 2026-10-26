"use client";

import { useEffect, useState } from "react";

/**
 * The audit trail's typewriter. Lines appear one at a time; the line being
 * typed is split into per-char spans whose animation delays are staggered
 * by index — the Aceternity typewriter, done with CSS instead of JS timers
 * per character. Finished lines render as plain text (visually identical to
 * the end state of the spans, so the swap is seamless), and the whole log
 * holds, then loops. Reduced motion: the finished log, held still.
 */

const CHAR_MS = 16;
const FADE_MS = 200;
const PAUSE_MS = 750;
const HOLD_MS = 2600;

const LINES = [
  { ts: "14:02:11", tag: "SCANNER", msg: "unpacked vuln-app.zip — 214 files, 38.2 MB" },
  { ts: "14:02:14", tag: "SCANNER", msg: "gitleaks → 3 hardcoded secrets (.env:2, config.py:9)" },
  { ts: "14:02:19", tag: "RT-01", msg: "staged SSRF payload against /api/scan?url=" },
  { ts: "14:02:24", tag: "RT-02", msg: "auth bypass confirmed on /dashboard — no route guard" },
  { ts: "14:02:31", tag: "BT-01", msg: "refuted XSS-4 · template auto-escaping holds" },
  { ts: "14:02:38", tag: "JUDGE", msg: "panel merged → 9 findings · risk 78 · report ready" },
];

export default function ActivityLog({ className = "" }: { className?: string }) {
  const [idx, setIdx] = useState(0);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  /* Advance one line every (chars × CHAR_MS + fade + pause); after the last
     line, hold the finished log, then loop. */
  useEffect(() => {
    if (reduced) return;
    const current = LINES[idx];
    if (!current) {
      const t = window.setTimeout(() => setIdx(0), HOLD_MS);
      return () => window.clearTimeout(t);
    }
    const t = window.setTimeout(
      () => setIdx((i) => i + 1),
      current.msg.length * CHAR_MS + FADE_MS + PAUSE_MS,
    );
    return () => window.clearTimeout(t);
  }, [idx, reduced]);

  const typedIdx = reduced ? LINES.length : idx;

  return (
    <div className={`lf-log ${className}`} aria-live="polite">
      {LINES.map((line, i) => {
        if (i < typedIdx || reduced) {
          return (
            <div key={i} className="grid grid-cols-[64px_66px_minmax(0,1fr)] gap-3">
              <span className="ts">{line.ts}</span>
              <span className="tag">{line.tag}</span>
              <span className="msg">{line.msg}</span>
            </div>
          );
        }
        if (i > typedIdx) return <div key={i} className="h-0" />;
        /* The line being typed: per-char spans, staggered by index. */
        return (
          <div key={i} className="grid grid-cols-[64px_66px_minmax(0,1fr)] gap-3" aria-hidden="true">
            <span className="ts">{line.ts}</span>
            <span className="tag">{line.tag}</span>
            <span className="msg">
              {line.msg.split("").map((ch, ci) => (
                <span key={ci} className="lf-char" style={{ animationDelay: `${ci * CHAR_MS}ms` }}>
                  {ch}
                </span>
              ))}
              <span className="lf-caret" aria-hidden="true" />
            </span>
          </div>
        );
      })}
    </div>
  );
}
