"use client";

import { useMemo, useState } from "react";
import Icon from "./Icon";
import {
  buildPresenceFixAllPrompt,
  buildPresenceFixPrompt,
  type PresenceRecommendation,
} from "@/lib/presence";

/**
 * The presence report section: SEO, AI-answer visibility, and brand presence
 * recommendations — the "complete package" half of the product, rendered with
 * the same chrome and fix-prompt flow as the security findings.
 *
 * Copy-to-clipboard mirrors FindingsExplorer: build the text on click, hand
 * it to the clipboard, flash the button. One prompt per recommendation, one
 * for the whole list — the same shape a security finding offers.
 */

const IMPACT_ORDER = { high: 0, medium: 1, low: 2 } as const;

const IMPACT_STYLE: Record<PresenceRecommendation["impact"], { dot: string; text: string }> = {
  high: { dot: "var(--color-crit)", text: "text-crit" },
  medium: { dot: "var(--color-med)", text: "text-med" },
  low: { dot: "var(--color-low)", text: "text-ok" },
};

const CATEGORY_LABEL: Record<PresenceRecommendation["category"], string> = {
  seo: "SEO",
  aeo: "AEO",
  brand: "Brand",
};

function RecCard({ rec, index }: { rec: PresenceRecommendation; index: number }) {
  const [copied, setCopied] = useState(false);
  const style = IMPACT_STYLE[rec.impact];

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(buildPresenceFixPrompt(rec));
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      setCopied(false);
    }
  }

  return (
    <article
      className="rounded-[10px] border p-4 transition-colors"
      style={{ borderColor: "var(--color-line)", background: "var(--color-ink)" }}
    >
      <header className="flex items-baseline gap-2.5">
        <span className="font-mono text-[11px] text-mist">{String(index + 1).padStart(2, "0")}</span>
        <span
          className={`inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.08em] ${style.text}`}
        >
          <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: style.dot }} />
          {rec.impact} · {CATEGORY_LABEL[rec.category]}
        </span>
      </header>

      <h3 className="mt-1.5 text-[14.5px] font-semibold leading-snug">{rec.title}</h3>

      <dl className="mt-2 space-y-1.5 text-[13px] leading-relaxed">
        <div>
          <dt className="inline font-mono text-[11px] uppercase tracking-wide" style={{ color: "var(--color-crit)" }}>wrong: </dt>
          <dd className="inline font-medium text-fog">{rec.whatIsWrong}</dd>
        </div>
        <div>
          <dt className="inline font-mono text-[11px] uppercase tracking-wide text-mist">why: </dt>
          <dd className="inline text-mist">{rec.whyItMatters}</dd>
        </div>
        <div>
          <dt className="inline font-mono text-[11px] uppercase tracking-wide" style={{ color: "var(--color-ok)" }}>fix: </dt>
          <dd className="inline font-medium text-fog">{rec.howToFix}</dd>
        </div>
      </dl>

      <footer className="mt-3 flex flex-wrap items-center gap-3 border-t pt-2.5" style={{ borderColor: "var(--color-line)" }}>
        <button
          type="button"
          onClick={copyPrompt}
          className="inline-flex items-center gap-1.5 font-mono text-[11px] text-fog transition-colors hover:text-ink"
          title="Copy a ready-to-paste prompt that makes your AI implement this improvement"
        >
          <Icon name={copied ? "check" : "copy"} size={12} />
          {copied ? "copied" : "fix prompt"}
        </button>
        <span className="font-mono text-[10.5px] text-mist">{rec.evidence}</span>
        {rec.targetPath && (
          <span className="ml-auto font-mono text-[10.5px] text-mist">{rec.targetPath}</span>
        )}
      </footer>
    </article>
  );
}

export default function PresenceSection({
  recommendations,
  projectName,
}: {
  recommendations: PresenceRecommendation[];
  projectName: string;
}) {
  const [copiedAll, setCopiedAll] = useState(false);

  const sorted = useMemo(
    () =>
      [...recommendations].sort(
        (a, b) => IMPACT_ORDER[a.impact] - IMPACT_ORDER[b.impact]
      ),
    [recommendations]
  );

  if (sorted.length === 0) return null;

  const high = sorted.filter((r) => r.impact === "high").length;

  async function copyAll() {
    try {
      await navigator.clipboard.writeText(buildPresenceFixAllPrompt(sorted, projectName));
      setCopiedAll(true);
      setTimeout(() => setCopiedAll(false), 1400);
    } catch {
      setCopiedAll(false);
    }
  }

  return (
    // Collapsed by default like the transcript and the suspicious-code panel:
    // on the one-page-tall report the header (with its counts) is the resting
    // state, and the body scrolls inside a bounded height when opened.
    <details className="ref-card min-w-0 px-5 py-4" id="presence">
      <summary className="flex cursor-pointer list-none items-center justify-between text-[17px] font-semibold tracking-[-0.01em] text-[#fcfcfc]">
        Presence
        <span className="text-[13px] font-normal text-[#a1a1a1]">
          seo · aeo · brand · {sorted.length} recommendation{sorted.length === 1 ? "" : "s"}
          {high ? ` · ${high} high-impact` : ""}
        </span>
      </summary>
      <div className="relative mt-4 max-h-[40vh] space-y-3 overflow-y-auto">
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
          <p className="max-w-[70ch] font-mono text-[11.5px] leading-relaxed text-mist">
            Security is half the report. These are the gaps that keep the app invisible —
            to search engines, to AI answer engines, and to a first-time visitor — with a
            paste-ready fix prompt for each, same as the findings above.
          </p>
          <button
            type="button"
            onClick={copyAll}
            className="ml-auto inline-flex items-center gap-1.5 font-mono text-[11px] text-fog transition-colors hover:text-ink"
            title="Copy one prompt that implements every recommendation below, highest impact first"
          >
            <Icon name={copiedAll ? "check" : "copy"} size={12} />
            {copiedAll ? "copied" : "fix-all prompt"}
          </button>
        </div>
        {sorted.map((rec, i) => (
          <RecCard key={rec.id} rec={rec} index={i} />
        ))}
      </div>
    </details>
  );
}
