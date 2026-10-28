/**
 * Free-plan allowance: one completed scan per calendar day (UTC). The counter
 * is a day window, not a lifetime total, so yesterday's scans never count
 * against today and nothing has to be reset by a cron.
 */
export const FREE_SCANS_PER_DAY = Number(process.env.FREE_SCANS_PER_DAY ?? 1);

/**
 * Kill switch for the free-scan paywall.
 *
 * On by default now that the paid plans are live. Set `PAYWALL_ENABLED=false`
 * in the environment to open the scanning flow while testing; the gate, the
 * 402 and the sidebar allowance all hang off this one flag.
 */
export const PAYWALL_ENABLED =
  (process.env.PAYWALL_ENABLED ?? "true").trim().toLowerCase() !== "false";

/** The instant the daily allowance refills: 00:00 UTC on `now`'s date. */
export function startOfUtcDay(now: Date | number = new Date()): Date {
  const d = new Date(now);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

/** Every UTC day is exactly 24h — no DST to compensate for. */
export function nextUtcDayStart(now: Date | number = new Date()): Date {
  return new Date(startOfUtcDay(now).getTime() + 24 * 60 * 60 * 1000);
}

export function trialsLeftInfo(usedToday: number): {
  left: number;
  limit: number;
  exhausted: boolean;
  paywallEnabled: boolean;
} {
  const left = Math.max(0, FREE_SCANS_PER_DAY - usedToday);
  return {
    left,
    limit: FREE_SCANS_PER_DAY,
    exhausted: left <= 0,
    paywallEnabled: PAYWALL_ENABLED,
  };
}
