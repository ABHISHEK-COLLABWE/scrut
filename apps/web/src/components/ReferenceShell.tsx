import BackArrow from "./BackArrow";
import BrandMark from "./BrandMark";

/**
 * The chrome every scan page shares: one compact top bar and the content.
 *
 * The bar carries the back arrow, the logo and the wordmark, and nothing else
 * — no project name, no caption, no state word. The arrow is the exit that
 * works from any view, Map included, where the rail and its dashboard CTA are
 * not on the page at all. The bar paints nothing, so the dotted ground runs
 * underneath it.
 */

export default function ReferenceShell({
  children,
  fill = false,
}: {
  children: React.ReactNode;
  /**
   * Make the shell exactly one viewport tall and hand the leftover height to
   * the children, so a page can pin its header and give the map the whole
   * screen. The map fits itself into that height, so pinning is safe even on
   * a phone. `dvh` rather than `vh`: on a phone `100vh` includes the browser
   * toolbars, so the bottom of the shell (and the map with it) sat underneath
   * them with no way to scroll to it.
   */
  fill?: boolean;
}) {
  return (
    // `relative` is load-bearing, not decoration — same trap as the dashboard:
    // a nested scroll container inside a static ancestor leaks its content
    // height into the document, so the page scrolls thousands of px through
    // empty space while every visible box fits.
    <div
      className={`ref-scope relative flex flex-col${
        fill ? " ref-scan h-[100dvh] min-h-0 overflow-hidden" : ""
      }`}
    >
      <header className="sticky top-0 z-20">
        <div className="flex w-full items-center gap-4 px-5 py-2.5">
          {/* Back first, then the brand: the bar is the one row every view of
              the scan keeps, so it is where the exit has to live. */}
          <div className="flex items-center gap-3">
            <BackArrow />
            <span className="flex items-center gap-2.5 text-fog" aria-label="RepoRadar">
              <BrandMark size={18} />
              <span className="font-mono text-[15px] font-semibold uppercase tracking-[0.24em]">
                reporadar
              </span>
            </span>
          </div>
        </div>
      </header>

      <div
        className={
          fill
            ? // No gutters in fill mode: the scan canvas is the page below
              // the bar, edge to edge, so its dotted ground never stops at a
              // card border.
              "flex min-h-0 w-full flex-1 flex-col"
            : "mx-auto w-full max-w-[1200px] px-5 py-5"
        }
      >
        {children}
      </div>
    </div>
  );
}
