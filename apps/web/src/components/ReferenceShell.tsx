import Link from "next/link";

/**
 * The chrome every scan page shares: one compact top bar and the content.
 *
 * It used to carry a greeting ("Good afternoon"), a fake date chip, a
 * "Customize" button and a "⋯" button — none of which did anything, and all of
 * which sat between the reader and the scan. What is left is what works: the
 * way back to the dashboard, the project being scanned, and the one action that
 * exists (start another scan).
 *
 * The "SC" avatar is gone too. There is no sign-in, so initials for an account
 * that does not exist were identity theatre — and Nav (the other shell) had
 * already dropped it for exactly that reason, which left two headers disagreeing
 * about what belonged in the top-right corner. /account is still reachable from
 * Nav on /scan/new.
 */

export default function ReferenceShell({
  title,
  children,
}: {
  /** Breadcrumb leaf, e.g. the project being scanned. */
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="ref-scope min-h-screen">
      <header className="sticky top-0 z-20 border-b border-white/10 bg-[#0a0a0a]/92 backdrop-blur">
        <div className="mx-auto flex max-w-[1200px] items-center gap-3 px-5 py-3">
          <Link
            href="/dashboard"
            className="text-[13px] text-[#a1a1a1] transition-colors hover:text-[#fcfcfc]"
          >
            Dashboard
          </Link>
          <span className="text-[#3a3a3a]" aria-hidden="true">
            /
          </span>
          <span className="max-w-[46ch] truncate text-[13px] font-semibold text-[#fcfcfc]">
            {title}
          </span>

          <div className="ml-auto flex items-center gap-2">
            <Link
              href="/scan/new"
              className="rounded-lg bg-[#fcfcfc] px-3.5 py-1.5 text-[13px] font-semibold text-[#0a0a0a] transition-colors hover:bg-white/90"
            >
              New scan
            </Link>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-[1200px] px-5 py-5">{children}</div>
    </div>
  );
}
