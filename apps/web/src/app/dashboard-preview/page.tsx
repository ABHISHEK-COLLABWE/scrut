import type { Metadata } from "next";
import DashboardView from "../dashboard/DashboardView";
import { PREVIEW_VIEWER, previewScans } from "./fixture";

/**
 * Dashboard capture fixture (auth-free, noindex).
 *
 * Renders the very DashboardView the signed-in product serves, over the
 * deterministic corpus in fixture.ts. It exists so `public/dashboard-live.png`
 * — the landing hero and the product-page embed — can be re-captured without a
 * Clerk session and without seeding the shared database, which is what made
 * the old screenshot go stale: the populated dashboard it showed no longer had
 * data to reproduce it from.
 *
 * The slanted hero crops this same page, so regenerating the capture is:
 * screenshot http://localhost:3000/dashboard-preview at 1280×1333.
 */
export const metadata: Metadata = {
  title: "Scrut — dashboard preview",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default function DashboardPreviewPage() {
  const nowMs = Date.now();
  return (
    <DashboardView
      scans={previewScans(nowMs)}
      viewer={PREVIEW_VIEWER}
      nowMs={nowMs}
      showAllowance={false}
      liveUrlScans
    />
  );
}
