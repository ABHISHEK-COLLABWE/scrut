/* Hero proof lockup — five overlapping capability circles and the claim they
   stand for. Strictly black and white by design: the four "scout" circles
   (terminal, fleet burst, database, source code) are black with white glyphs,
   and the frontmost circle inverts to white carrying the scanner's shield.
   Every circle is rimmed in white so the overlaps read cleanly; the front
   circle is kept in front by size and its solid black shield. Inline SVG
   keeps it crisp at any scale, needs no image asset, and reuses the app's
   own stroke iconography. */

import Icon from "./Icon";

/* Scout circles, back to front. The first glyph is a terminal prompt drawn
   inline (the app icon set has no terminal), the rest reuse the Icon set. */
const SCOUTS = ["terminal", "bolt", "database", "code"] as const;

/** Avatar-stack badge for the hero: circles + claim. Purely presentational,
    so layout (static centered on small screens, absolute against the
    headline's top-right on large ones) is decided by the parent's className. */
export default function SecurityChecksLockup({ className = "" }: { className?: string }) {
  return (
    <div className={className}>
      <span className="flex items-center">
        <span className="flex items-center" aria-hidden="true">
          {SCOUTS.map((name, i) => (
            <span
              key={name}
              className={`grid h-8 w-8 place-items-center rounded-full bg-[#0A0A0A] text-white ring-2 ring-white lg:h-10 lg:w-10 ${i > 0 ? "-ml-2.5 lg:-ml-3" : ""}`}
            >
              {name === "terminal" ? (
                <svg
                  viewBox="0 0 24 24"
                  className="text-white"
                  width={15}
                  height={15}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M4 17l6-6-6-6" />
                  <path d="M12 19h8" />
                </svg>
              ) : (
                <Icon name={name} size={15} className="text-white lg:h-[18px] lg:w-[18px]" />
              )}
            </span>
          ))}
          {/* The scanner itself — frontmost, a step larger, white like its
              rim, and carrying the one solid-black glyph in the stack: the
              shield, filled with a black outline, its check left white. The
              soft shadow keeps the white-on-pale disc legible next to the
              black scouts. */}
          <span className="-ml-3 grid h-9 w-9 place-items-center rounded-full bg-white text-[#0A0A0A] shadow-[0_2px_6px_rgba(10,10,10,0.18)] ring-2 ring-white lg:-ml-3.5 lg:h-11 lg:w-11">
            <svg
              viewBox="0 0 24 24"
              className="h-[17px] w-[17px] text-[#0A0A0A] lg:h-5 lg:w-5"
              fill="currentColor"
              stroke="currentColor"
              strokeWidth={1.6}
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3l7 3v5.5c0 4.6-3 7.7-7 9.5-4-1.8-7-4.9-7-9.5V6z" />
              <path d="M9 12l2 2 4-4.2" fill="none" stroke="#FFFFFF" strokeWidth={2} />
            </svg>
          </span>
        </span>
        <span className="ml-3.5 whitespace-nowrap font-display text-[17px] font-semibold tracking-[-0.02em] text-[#0A0A0A] lg:text-[20px]">
          220+ security checks
        </span>
      </span>
    </div>
  );
}
