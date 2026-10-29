/**
 * Instant navigation feedback while a scan report loads.
 *
 * The scan route is dynamic (owner-scoped data + auth) and its lambda can be
 * cold; without this skeleton, clicking a scan from the dashboard looks like
 * nothing happened. The layout here matches the report page's two-column
 * first paint (summary rail, findings list).
 */
export default function ScanLoading() {
  return (
    <main className="min-h-screen bg-[#FAFAF8] text-[#18181B]">
      <div className="mx-auto w-full max-w-6xl px-6 py-10">
        <div className="h-9 w-64 max-w-full animate-pulse rounded-md bg-[#18181B]/10" />
        <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-[320px_1fr]">
          <div className="h-48 animate-pulse rounded-xl border border-black/5 bg-[#18181B]/5" />
          <div className="space-y-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-24 animate-pulse rounded-xl border border-black/5 bg-[#18181B]/5"
              />
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
