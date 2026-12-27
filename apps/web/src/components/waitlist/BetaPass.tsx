import BrandMark from "@/components/BrandMark";
import Icon from "@/components/Icon";
import {
  PRO_MONTHLY_USD,
  PRO_SCANS_PER_MONTH,
  TRIAL_DAYS,
  TRIAL_SCANS_PER_DAY,
} from "@/lib/pricing";

/**
 * The hook: an admission pass, built from markup so it stays sharp.
 *
 * The stub shows the honest next number on the list (the live `WaitlistEntry`
 * count + 1), passed in from the server. When the form on this page succeeds,
 * the stub flips to the visitor's own place — the one piece of motion on the
 * page that carries actual information.
 *
 * The pass advertises the product as it actually is today (free trial, then
 * Pro) rather than an old beta-access promise: access is already open to
 * everyone, and the list is only for product updates.
 */
export default function BetaPass({
  next,
  joined = false,
  position = null,
}: {
  next: number;
  joined?: boolean;
  position?: number | null;
}) {
  const number = String(joined && position ? position : next).padStart(3, "0");
  const stubLabel = joined ? "Your spot" : "Next in line";

  return (
    <div className="relative mx-auto w-full max-w-[440px]">
      <div
        aria-hidden="true"
        className="absolute -inset-8 -z-10 rounded-[48px] bg-[radial-gradient(ellipse_at_center,rgba(10,10,10,0.12),rgba(255,255,255,0)_70%)]"
      />

      <div className="overflow-hidden rounded-[24px] border border-[#1F1F22] bg-[#0B0B0C] text-white shadow-[0_60px_110px_-55px_rgba(10,10,10,0.7)] transition-transform duration-500 ease-out lg:-rotate-[1.5deg] lg:hover:rotate-0">
        <div className="flex">
          <div className="min-w-0 flex-1 p-6 sm:p-8">
            <div className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-2 text-white">
                <BrandMark size={17} />
                <span className="font-display text-[12px] font-semibold tracking-[0.2em]">
                  ORPE
                </span>
              </span>
              <span className="font-mono text-[9.5px] uppercase tracking-[0.18em] text-white/35">
                Early access
              </span>
            </div>

            <p className="mt-10 font-mono text-[10px] uppercase tracking-[0.2em] text-white/35">
              Available now
            </p>
            <p className="mt-2 font-display text-[30px] font-extrabold leading-[1.02] tracking-[-0.035em] sm:text-[36px]">
              Try it free for {TRIAL_DAYS} days.
            </p>

            <ul className="mt-6 space-y-2.5 text-[13.5px] text-white/70">
              {[
                `${TRIAL_SCANS_PER_DAY} scans a day during the trial`,
                `${PRO_SCANS_PER_MONTH} scans a month on Pro — $${PRO_MONTHLY_USD}`,
                "Every finding, with a fix",
              ].map((item) => (
                <li key={item} className="flex items-center gap-2.5">
                  <Icon
                    name="check"
                    size={13}
                    className="shrink-0 text-[#00C758]"
                  />
                  {item}
                </li>
              ))}
            </ul>

            <div className="mt-8 flex items-center justify-between border-t border-dashed border-white/15 pt-4 font-mono text-[9.5px] uppercase tracking-[0.16em] text-white/35">
              <span>{joined ? "On the list" : "No card"}</span>
              <span>Orpe 2026</span>
            </div>
          </div>

          <div className="relative w-[88px] shrink-0 border-l border-dashed border-white/15 bg-white/[0.045] sm:w-[100px]">
            {/* White circles on the perforation read as punched notches. */}
            <span
              aria-hidden="true"
              className="absolute -left-2 -top-2 h-4 w-4 rounded-full bg-white"
            />
            <span
              aria-hidden="true"
              className="absolute -bottom-2 -left-2 h-4 w-4 rounded-full bg-white"
            />
            <div className="flex h-full flex-col items-center justify-between py-6">
              <span className="font-mono text-[9.5px] uppercase tracking-[0.22em] text-white/40 [writing-mode:vertical-rl]">
                {stubLabel}
              </span>
              <span
                className={`font-display text-[28px] font-extrabold tracking-[-0.04em] transition-colors sm:text-[32px] ${
                  joined ? "text-[#00C758]" : "text-white"
                }`}
              >
                {number}
              </span>
              <span className="font-mono text-[9.5px] uppercase tracking-[0.22em] text-white/40 [writing-mode:vertical-rl]">
                Orpe 2026
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
