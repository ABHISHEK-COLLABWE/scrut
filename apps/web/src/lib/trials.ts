/**
 * Scan entitlement.
 *
 * There is no free scan tier. The live demo is the free showcase; scanning a
 * real project requires Pro. Pro covers a fixed number of completed repo scans
 * per calendar month (UTC), so the AI panel's cost is bounded per subscriber.
 *
 * The month is a window, not a lifetime total: a new month starts a fresh
 * allowance with no cron to reset anything.
 */
import { PRO_SCANS_PER_MONTH } from "./pricing";

/** Free accounts get no scans; the demo is the only free path. */
export const FREE_SCANS = 0;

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

/** 402 body for a signed-in account with no paid entitlement. */
export function upgradeRequiredBody(): {
  error: "upgrade_required";
  message: string;
  upgradeUrl: string;
} {
  return {
    error: "upgrade_required",
    message: `Scanning a project is a Pro feature. Upgrade for ${PRO_SCANS_PER_MONTH} repo scans a month. The live demo is free.`,
    upgradeUrl: "/#pricing",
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
    message: `Pro includes ${PRO_SCANS_PER_MONTH} repo scans a month. Your allowance resets on the 1st (UTC).`,
    resetsAt: nextUtcMonthStart().toISOString(),
  };
}

/**
 * The dashboard's view of the allowance. `used` counts completed scans since
 * the start of the UTC month; a free account's limit is zero.
 */
export function scanAllowanceInfo(
  usedThisMonth: number,
  isPro: boolean
): {
  left: number;
  limit: number;
  used: number;
  exhausted: boolean;
  isPro: boolean;
  paywallEnabled: boolean;
} {
  const used = Math.max(0, Math.floor(usedThisMonth));
  const limit = isPro ? PRO_SCANS_PER_MONTH : FREE_SCANS;
  const left = Math.max(0, limit - used);
  return {
    left,
    limit,
    used,
    exhausted: left <= 0,
    isPro,
    paywallEnabled: PAYWALL_ENABLED,
  };
}
