import Link from "next/link";
import { countCompletedScans } from "@/lib/scans";
import { getVisitorId } from "@/lib/visitor";
import { FREE_SCAN_LIMIT, PAYWALL_ENABLED } from "@/lib/trials";
import BrandMark from "./BrandMark";
import Icon from "./Icon";

/**
 * The app shell bar. Deliberately thin: a product like this should spend its
 * pixels on the report, not on chrome. The one piece of persistent state is
 * the scan allowance, because it is the thing a free user needs to know.
 *
 * There is no account chip any more — with no sign-in, an avatar would be
 * decoration pretending to be identity.
 */
export default async function Nav() {
  const visitorId = await getVisitorId();
  let left = FREE_SCAN_LIMIT;
  if (visitorId) {
    const used = await countCompletedScans(visitorId).catch(() => 0);
    left = Math.max(0, FREE_SCAN_LIMIT - used);
  }

  return (
    <header className="sticky top-0 z-30 border-b border-line bg-ink/92 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1180px] items-center gap-6 px-4 py-2.5">
        <Link href="/" className="flex items-center gap-2.5" aria-label="Secura home">
          <BrandMark size={19} className="brandmark" />
          <span className="chrome-text font-display text-[15px] font-bold tracking-[0.22em]">
            SECURA
          </span>
        </Link>

        {/* The links collapse on a phone: squeezing three of them next to the
            wordmark clipped the brand and wrapped "Live demo" onto two lines. */}
        <nav className="hidden items-center gap-5 text-[13.5px] sm:flex" aria-label="Main">
          <Link href="/dashboard" className="text-mist transition-colors hover:text-fog">
            Dashboard
          </Link>
          <Link href="/scan/demo" className="text-mist transition-colors hover:text-fog">
            Demo
          </Link>
          <Link href="/scan/new" className="text-mist transition-colors hover:text-fog">
            New scan
          </Link>
        </nav>

        <div className="ml-auto flex items-center gap-3">
          {/* Allowance readout: the free tier's only real constraint, so it
              stays visible instead of hiding behind another page. Hidden while
              the paywall is disabled — the allowance is then meaningless. */}
          {PAYWALL_ENABLED && (
            <span
              className="hidden items-center gap-1.5 font-mono text-[11px] text-mist sm:flex"
              title={left > 0 ? `${left} free scans left` : "free scans used"}
            >
              <span className="flex gap-1" aria-hidden="true">
                {Array.from({ length: FREE_SCAN_LIMIT }).map((_, i) => (
                  <span
                    key={i}
                    className="h-2.5 w-[3px] rounded-full"
                    style={{ background: i < left ? "var(--color-fog)" : "var(--color-line)" }}
                  />
                ))}
              </span>
              {left > 0 ? `${left} free` : "free used"}
            </span>
          )}
          <Link
            href="/account"
            className="flex h-7 w-7 items-center justify-center rounded-full border border-line text-mist transition-colors hover:border-fog hover:text-fog"
            title="Your scans"
            aria-label="Your scans"
          >
            <Icon name="list" size={14} />
          </Link>
        </div>
      </div>
    </header>
  );
}
