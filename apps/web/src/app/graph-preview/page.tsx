import type { Metadata } from "next";
import GraphPreview from "./GraphPreview";

/**
 * Scan-graph preview fixture (auth-free, noindex).
 *
 * Renders the very <ScanGraph /> the dashboard uses, fed with the same demo
 * report corpus the /scan/demo page replays. It exists so the redesigned
 * dashboard can be captured for the landing page without a Clerk session, and
 * so the graph's visual state can be QA'd in isolation. It serves no data and
 * no route the product needs — when /dashboard.png is regenerated this is the
 * page that gets screenshotted.
 */
export const metadata: Metadata = {
  title: "RepoRadar — scan graph preview",
  robots: { index: false, follow: false },
};

export default function GraphPreviewPage() {
  return (
    <main className="ref-scope bg-[linear-gradient(180deg,#F7F9FD_0%,#EDF1F9_100%)] p-6">
      {/* Fixed height, like the dashboard's slot: ScanGraph fills its parent,
          so an auto-height container would let the fan stretch unbounded. */}
      <section className="ref-card mx-auto h-[756px] max-w-[1440px] overflow-hidden rounded-xl p-1 rounded-2xl">
        <GraphPreview />
      </section>
    </main>
  );
}
