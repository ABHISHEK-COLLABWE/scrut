import type { Metadata } from "next";
import { auth } from "@clerk/nextjs/server";
import { cachedListScans } from "@/lib/scans";
import { ensureUser, getDashboardContext, getOwnerId } from "@/lib/auth";
import DashboardView from "./DashboardView";

export const metadata: Metadata = {
  title: "Dashboard — Scrut",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function Dashboard() {
  // The dashboard is the signed-in surface: scans, findings and the paywall
  // counter all key on the visitor's identity. The middleware already
  // redirects anonymous requests to the sign-in catch-all; this second check
  // is a guard if that matcher ever drifts.
  await auth.protect();

  const ownerId = await getOwnerId();
  // First signed-in touch starts the 7-day free trial: the mirror row (with
  // its trial clock) exists before the allowance is read.
  await ensureUser();
  const [scans, account] = await Promise.all([
    ownerId ? cachedListScans(ownerId) : Promise.resolve([]),
    getDashboardContext(ownerId),
  ]);

  // The server owns "now": the wave's window cutoff and hydration must read
  // the same instant. The fixture preview pins the same value so its capture
  // cannot shift under a day-boundary rerender.
  return (
    <DashboardView
      scans={scans}
      viewer={account.viewer}
      nowMs={Date.now()}
      liveUrlScans={account.liveUrlScans}
      billing={account.billing}
      trial={account.trial}
      canDelete
    />
  );
}
