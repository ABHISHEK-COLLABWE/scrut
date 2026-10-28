"use client";

import { useState } from "react";
import { FAQ_ITEMS } from "@/lib/faq";

/**
 * The landing FAQ — an accordion of hairline cards. One row open at a time;
 * the answer expands with the grid-rows 0fr→1fr trick (animatable height
 * without measuring), and the plus glyph rotates 45° into a close mark.
 *
 * The copy lives in lib/faq.ts so the FAQPage structured data is the same text
 * a reader sees, not a second paraphrase of it.
 */

const ITEMS = FAQ_ITEMS;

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
