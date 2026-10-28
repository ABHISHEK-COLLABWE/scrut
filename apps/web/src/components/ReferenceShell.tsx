/**
 * The chrome every scan page shares: one compact top bar and the content.
 *
 * It used to carry a greeting ("Good afternoon"), a fake date chip, a
 * "Customize" button and a "⋯" button — none of which did anything, and all of
 * which sat between the reader and the scan. Then it carried a breadcrumb and
 * two action buttons — which duplicated the card header right below: the
 * project name appeared twice, and a button row competed with the one that
 * matters.
 *
 * What is left is one line that reads brand → project → state → actions,
 * end to end: the wordmark, the project being scanned with its quiet caption,
 * the scan's state word with its dot, and the way back to the dashboard —
 * which moved up from the map's old overhead strip so the bar carries the
 * whole story and the canvas answers with its full height.
 *
 * The "SC" avatar is gone too. There is no sign-in, so initials for an account
 * that does not exist were identity theatre — and the marketing header had
 * already dropped it, which left two headers disagreeing about what belonged
 * in the top-right corner.
 */

export default function ReferenceShell({
  title,
  children,
  fill = false,
  liveline,
  actions,
}: {
  /** The project being scanned. */
  title: string;
  children: React.ReactNode;
  /**
   * Make the shell exactly one viewport tall and hand the leftover height to
   * the children, so a page can pin its header and give the map the whole
   * screen. The map scrolls inside its own canvas, so pinning is safe even on
   * a phone. `dvh` rather than `vh`: on a phone `100vh` includes the browser
   * toolbars, so the bottom of the shell (and the map with it) sat underneath
   * them with no way to scroll to it.
   */
  fill?: boolean;
  /**
   * The scan's state, spoken in one small word with a dot: live while the
   * run streams, complete once it lands, failed if it dies. Optional — a
   * page without a run renders the bar without it.
   */
  liveline?: "live" | "done" | "failed";
  /** The bar's closing actions, laid down at its right end. */
  actions?: React.ReactNode;
}) {
  return (
    // `relative` is load-bearing, not decoration — same trap as the dashboard:
    // a nested scroll container inside a static ancestor leaks its content
    // height into the document, so the page scrolls thousands of px through
    // empty space while every visible box fits.
    <div
      className={`ref-scope relative flex flex-col${
        fill ? " h-[100dvh] min-h-0 overflow-hidden" : ""
      }`}
    >
      <header className="sticky top-0 z-20">
        <div className="flex w-full items-center gap-4 px-5 py-2.5">
          {/* One line, end to end: the wordmark leads, the project follows
              after a hairline, the state word rides the middle, and the two
              actions close the bar at its right end. No backdrop and no
              max-width — the bar is the page's own first row, edge to edge,
              so the wordmark and the actions sit flush with the card below. */}
          <div className="flex items-center gap-3.5">
            <span
              className="font-mono text-[15px] font-semibold uppercase tracking-[0.24em] text-fog"
              aria-label="Secura"
            >
              secura
            </span>
            <span className="h-7 w-px bg-line" aria-hidden="true" />
            <div className="flex flex-col leading-none">
              <span className="max-w-[52ch] truncate text-[16px] font-semibold tracking-[-0.01em] text-fog">
                {title}
              </span>
              <span className="mt-1 font-mono text-[11px] font-medium uppercase tracking-[0.2em] text-mist">
                scan report
              </span>
            </div>
          </div>
          {liveline && (
            <span className={`ref-liveline ref-liveline-${liveline} mx-auto`} role="status">
              <span className="ref-liveline-dot" aria-hidden="true" />
              {liveline === "done" ? "complete" : liveline}
            </span>
          )}
          {actions && (
            <div className="ml-auto flex items-center gap-2">{actions}</div>
          )}
        </div>
      </header>

      <div
        className={`w-full px-5 py-4${
          fill
            ? " flex min-h-0 flex-1 flex-col"
            : " mx-auto max-w-[1200px] py-5"
        }`}
      >
        {children}
      </div>
    </div>
  );
}
