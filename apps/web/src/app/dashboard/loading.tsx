/**
 * Instant navigation feedback for the dashboard's dynamic server render.
 *
 * `page.tsx` awaits auth plus four parallel data reads before any HTML is
 * produced, so a cold click on "Dashboard" used to sit on the previous screen
 * for the full round trip — reading as a dead button. This file is swapped in
 * the instant the navigation starts, while the real view streams in behind it.
 * Shapes mirror the dashboard's first paint: heading, subtitle, card grid.
 */
export default function DashboardLoading() {
  return (
    <main className="min-h-screen bg-[#FAFAF8] text-[#18181B]">
      <div className="mx-auto w-full max-w-6xl px-6 py-10">
        <div className="h-9 w-72 max-w-full animate-pulse rounded-md bg-[#18181B]/10" />
        <div className="mt-4 h-5 w-96 max-w-full animate-pulse rounded bg-[#18181B]/10" />
        <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="h-36 animate-pulse rounded-xl border border-black/5 bg-[#18181B]/5"
            />
          ))}
        </div>
      </div>
    </main>
  );
}
