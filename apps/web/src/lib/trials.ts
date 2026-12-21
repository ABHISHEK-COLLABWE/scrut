/**
 * Scan entitlement.
 *
 * Every signed-in account gets a 7-day free trial from its first signed-in
 * touch. During the trial it may run 2 scans per day (UTC) of any kind — repo
 * archive, single file or live URL all share the same allowance — using all
 * AI models. Single-file checks and live URL scans spend one of those two
 * daily slots.
 *
 * When the trial ends without a purchase the app is locked for scanning until
 * the account buys Pro. Pro covers a fixed number of scans per calendar month
 * (UTC), so the AI panel's cost is bounded per subscriber.
 *
 * Both windows are rolling: a new day/month starts a fresh allowance with no
 * cron to reset anything.
 */
import { PRO_SCANS_PER_MONTH, TRIAL_DAYS, TRIAL_SCANS_PER_DAY } from "./pricing";

/** Free accounts have no scans outside the trial; the demo is always free. */
export const FREE_SCANS = 0;

/** Trial length in milliseconds. */
export const TRIAL_MS = TRIAL_DAYS * 24 * 60 * 60 * 1000;

/**
 * Kill switch for the scan paywall.
 *
 * On by default: the paid plans are live. Set `PAYWALL_ENABLED=false` in the
 * environment to open the scanning flow while testing; the gate, the 402 and
 * the sidebar allowance all hang off this one flag.
 */
export const PAYWALL_ENABLED =
  (process.env.PAYWALL_ENABLED ?? "true").trim().toLowerCase() !== "false";

/** The instant the monthly allowance refills: 00:00 UTC on the 1st. */
export function startOfUtcMonth(now: Date | number = new Date()): Date {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}

/** First instant of the next UTC month. */
export function nextUtcMonthStart(now: Date | number = new Date()): Date {
  const d = startOfUtcMonth(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
}

/** The instant the daily allowance refills: 00:00 UTC of `now`'s day. */
export function startOfUtcDay(now: Date | number = new Date()): Date {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** First instant of the next UTC day. */
export function nextUtcDayStart(now: Date | number = new Date()): Date {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1));
}

/** Epoch ms when the trial of this account ends, or null when it never began. */
export function trialEndsAt(trialStartedAt: Date | number | null | undefined): number | null {
  if (trialStartedAt == null) return null;
  const start =
    trialStartedAt instanceof Date ? trialStartedAt.getTime() : Number(trialStartedAt);
  if (!Number.isFinite(start)) return null;
  return start + TRIAL_MS;
}

/** True while the 7-day trial that started at `trialStartedAt` is still open. */
export function isTrialActive(
  trialStartedAt: Date | number | null | undefined,
  now: Date | number = Date.now()
): boolean {
  const ends = trialEndsAt(trialStartedAt);
  if (ends === null) return false;
  return (now instanceof Date ? now.getTime() : now) < ends;
}

/** 402 body for an account whose 7-day trial has ended without a purchase. */
export function upgradeRequiredBody(): {
  error: "upgrade_required";
  message: string;
  upgradeUrl: string;
} {
  return {
    error: "upgrade_required",
    message: `Your ${TRIAL_DAYS}-day free trial has ended. Scanning is locked until you purchase Pro, which includes ${PRO_SCANS_PER_MONTH} scans a month. The live demo is free.`,
    upgradeUrl: "/#pricing",
  };
}

/** 402 body for a trial account that has spent today's 2 scans. */
export function trialDailyLimitBody(): {
  error: "trial_daily_limit_reached";
  message: string;
  resetsAt: string;
} {
  return {
    error: "trial_daily_limit_reached",
    message: `The free trial includes ${TRIAL_SCANS_PER_DAY} scans a day — repo, file or live URL. Your daily allowance resets at 00:00 UTC.`,
    resetsAt: nextUtcDayStart().toISOString(),
  };
}

/** 402 body for a Pro account that has spent this month's scans. */
export function monthlyLimitBody(): {
  error: "monthly_limit_reached";
  message: string;
  resetsAt: string;
} {
  return {
    error: "monthly_limit_reached",
    message: `Pro includes ${PRO_SCANS_PER_MONTH} scans a month — repo, file or live URL. Your allowance resets on the 1st (UTC).`,
    resetsAt: nextUtcMonthStart().toISOString(),
  };
}

/**
 * The dashboard's view of the allowance.
 *
 * Pro: `used` counts completed scans since the start of the UTC month.
 * Trial: `used` counts completed scans of any kind since the start of the UTC
 * day (repo, single file and live URL share the 2-a-day allowance).
 * Outside both, the limit is zero and scanning is locked.
 */
export function scanAllowanceInfo(
  usedInWindow: number,
  isPro: boolean,
  trial?: { active: boolean; endsAt: number | null } | null
): {
  left: number;
  limit: number;
  used: number;
  exhausted: boolean;
  isPro: boolean;
  trialActive: boolean;
  trialEndsAt: number | null;
  paywallEnabled: boolean;
} {
  const used = Math.max(0, Math.floor(usedInWindow));
  const trialActive = !isPro && Boolean(trial?.active);
  const limit = isPro
    ? PRO_SCANS_PER_MONTH
    : trialActive
      ? TRIAL_SCANS_PER_DAY
      : FREE_SCANS;
  const left = Math.max(0, limit - used);
  return {
    left,
    limit,
    used,
    exhausted: left <= 0,
    isPro,
    trialActive,
    trialEndsAt: trialActive ? trial?.endsAt ?? null : null,
    paywallEnabled: PAYWALL_ENABLED,
  };
}
