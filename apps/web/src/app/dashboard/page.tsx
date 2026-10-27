import { auth } from "@clerk/nextjs/server";
import { listScans } from "@/lib/scans";
import { getOwnerId, getViewer } from "@/lib/auth";
import DashboardView from "./DashboardView";

export const dynamic = "force-dynamic";

export default async function Dashboard() {
  // The dashboard is the signed-in surface: scans, findings and the paywall
  // counter all key on the visitor's identity. A signed-out request is
  // redirected to sign-in rather than shown an empty shell.
  await auth.protect();

  const ownerId = await getOwnerId();
  const [scans, viewer] = await Promise.all([
    ownerId ? listScans(ownerId) : Promise.resolve([]),
    getViewer(),
  ]);

  // The server owns "now": the wave's window cutoff and hydration must read
  // the same instant. The fixture preview pins the same value so its capture
  // cannot shift under a day-boundary rerender.
  return <DashboardView scans={scans} viewer={viewer} nowMs={Date.now()} />;
}
