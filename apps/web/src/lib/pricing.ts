/**
 * Pro pricing, in one place.
 *
 * The landing cards, the JSON-LD offers and any copy that quotes a number read
 * from here, so a price change cannot leave the marketing page and the
 * structured data disagreeing.
 *
 * The plan is deliberately a paid-from-day-one product: there is no free scan
 * tier. The live demo (`/scan/demo`) is the free showcase; scanning a real
 * project requires Pro. Pro covers a fixed number of repo scans a month rather
 * than "unlimited", so the cost of the AI panel is bounded per subscriber.
 */
export const PRO_MONTHLY_USD = 25;
/** Two months free against 12 × $25. */
export const PRO_YEARLY_USD = 250;
export const PRO_YEARLY_SAVINGS_USD = PRO_MONTHLY_USD * 12 - PRO_YEARLY_USD;

/** Completed repo scans a Pro subscriber gets per calendar month (UTC). */
export const PRO_SCANS_PER_MONTH = 10;

/** Length of the free trial that starts on the first signed-in touch. */
export const TRIAL_DAYS = 7;

/** Scans a trial account gets per day (UTC) for any kind of scan. */
export const TRIAL_SCANS_PER_DAY = 2;

/** Which Dodo subscription product a checkout is for. */
export type BillingInterval = "month" | "year";
