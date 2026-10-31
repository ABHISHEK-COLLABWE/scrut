/**
 * Instant navigation feedback for the waitlist page.
 *
 * Dynamic route (server render + backend count): a cold instance used to leave
 * the click looking dead until the page streamed. Centered card skeleton to
 * match the page's first paint.
 */
export default function WaitlistLoading() {
  return (
    <main className="min-h-screen bg-[#FAFAF8] text-[#18181B]">
      <div className="mx-auto flex min-h-[70vh] w-full max-w-md flex-col items-center justify-center px-6">
        <div className="h-8 w-56 animate-pulse rounded-md bg-[#18181B]/10" />
        <div className="mt-3 h-5 w-80 max-w-full animate-pulse rounded bg-[#18181B]/10" />
        <div className="mt-8 h-12 w-full max-w-sm animate-pulse rounded-lg border border-black/5 bg-[#18181B]/5" />
      </div>
    </main>
  );
}
