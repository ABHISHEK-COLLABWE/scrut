export const FREE_SCAN_LIMIT = Number(process.env.FREE_SCAN_LIMIT ?? 3);

/**
 * Kill switch for the free-trial paywall.
 *
 * Defaults to OFF so the core scanning flow is open while the product is being
 * tested — no visitor hits the trial counter, the 402, or the paywall modal.
 * Every piece of the original gating logic is preserved behind this flag: set
 * `PAYWALL_ENABLED=true` in the environment to turn the free-scan cap back on
 * (server-side 402, client modal, allowance counters, waitlist capture).
 */
export const PAYWALL_ENABLED =
  (process.env.PAYWALL_ENABLED ?? "").trim().toLowerCase() === "true";

export function trialsLeftInfo(completedScans: number): {
  left: number;
  limit: number;
  exhausted: boolean;
  paywallEnabled: boolean;
} {
  const left = Math.max(0, FREE_SCAN_LIMIT - completedScans);
  return { left, limit: FREE_SCAN_LIMIT, exhausted: left <= 0, paywallEnabled: PAYWALL_ENABLED };
}
