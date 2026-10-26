"use client";

import { useState } from "react";

/**
 * The landing FAQ — an accordion of hairline cards. One row open at a time;
 * the answer expands with the grid-rows 0fr→1fr trick (animatable height
 * without measuring), and the plus glyph rotates 45° into a close mark.
 */

const ITEMS = [
  {
    q: "What does Secura actually check?",
    a: "Every scan runs deterministic scanners — secrets (gitleaks), static analysis (ESLint security rules, Semgrep), and dependency audit (npm audit) — then an AI red team probes the running app while a blue team tries to refute each finding and a judge merges what survived. Over 220 checks in one pass.",
  },
  {
    q: "Is my code stored anywhere?",
    a: "Uploads travel encrypted and live only for the length of the retention window, after which they are deleted automatically. You can delete a scan and its artefacts at any time from the dashboard — deletion is immediate and cascades to the report.",
  },
  {
    q: "How is this different from a linter or GitHub Advanced Security?",
    a: "Linters pattern-match source; Secura attacks the app. The red team stages real exploits against your running routes, the blue team kills false positives, and the judge keeps only findings with a working exploit path — so what you get is evidence, not noise.",
  },
  {
    q: "What do I get in the free plan?",
    a: "Three full scans a month with the complete instrument stack and the full report in the browser — no credit card, no time limit. The report is interactive: filter by severity, read the evidence, copy the fix prompts.",
  },
  {
    q: "What's the waitlist for Pro?",
    a: "Pro ($19/mo, invite-only while we scale the agent fleet) adds unlimited scans, PDF + markdown export for client hand-offs, and deeper dynamic testing. Join the list from the pricing page and you'll get an invite as capacity opens.",
  },
];

export default function Faq() {
  const [open, setOpen] = useState(0);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-3">
      {ITEMS.map((item, i) => {
        const isOpen = open === i;
        return (
          <div
            key={i}
            className="rounded-2xl border border-[#E5E5E5] bg-white transition-colors hover:border-[#D4D4D4]"
          >
            <button
              type="button"
              onClick={() => setOpen(isOpen ? -1 : i)}
              aria-expanded={isOpen}
              className="flex w-full items-center justify-between gap-4 px-6 py-5 text-left"
            >
              <span className="font-display text-[16px] font-semibold text-[#0A0A0A]">
                {item.q}
              </span>
              <svg
                width="18"
                height="18"
                viewBox="0 0 18 18"
                fill="none"
                aria-hidden="true"
                className={`shrink-0 text-[#71717A] transition-transform duration-200 ${
                  isOpen ? "rotate-45" : ""
                }`}
              >
                <path d="M9 3v12M3 9h12" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
              </svg>
            </button>
            <div
              className={`grid transition-[grid-template-rows] duration-300 ease-out ${
                isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
              }`}
            >
              <div className="overflow-hidden">
                <p className="px-6 pb-5 text-[14.5px] leading-relaxed text-[#6B7280]">{item.a}</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
