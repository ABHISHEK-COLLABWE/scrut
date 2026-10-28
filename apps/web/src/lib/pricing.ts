/**
 * Pro pricing, in one place.
 *
 * The landing cards, the JSON-LD offers and any copy that quotes a number read
 * from here, so a price change cannot leave the marketing page and the
 * structured data disagreeing.
 */
export const PRO_MONTHLY_USD = 5;
export const PRO_YEARLY_USD = 55;
export const PRO_YEARLY_SAVINGS_USD = PRO_MONTHLY_USD * 12 - PRO_YEARLY_USD;

/** Which Dodo subscription product a checkout is for. */
export type BillingInterval = "month" | "year";
