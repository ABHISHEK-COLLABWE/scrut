/**
 * Should this client speculate — start fetching before the user commits?
 *
 * The "while hovering, start the work" acceleration (see
 * components/HoverPrefetchLink.tsx) must never fire for everyone: prefetching
 * costs a request per hovered destination, which is free on a desktop mouse
 * that hovers twice a session and pure waste on touch, metered, or slow
 * networks. This gate is the whole policy, so the component stays dumb and
 * the tests stay DOM-free.
 */

/** How long the pointer must rest before speculation starts. */
export const HOVER_DWELL_MS = 120;

export type SpeculateEnv = {
  /** window.matchMedia — absent everywhere outside a browser (SSR, tests). */
  matchMedia?: (query: string) => { matches: boolean };
  /** navigator.connection — the Network Information API (Chromium only). */
  connection?: { saveData?: boolean; effectiveType?: string };
};

export function speculateAllowed(env: SpeculateEnv | null | undefined): boolean {
  // Not a browser render? Never speculate.
  if (!env || typeof env.matchMedia !== "function") return false;
  // A hover-capable fine pointer — a real mouse on a real desktop. Touch
  // devices report (hover: none)/(pointer: coarse): they keep the current
  // design, per the product's own rule, and can't hover anyway.
  if (!env.matchMedia("(hover: hover) and (pointer: fine)").matches) return false;
  // Respect the browser's own pessimization signals when they exist.
  if (env.connection?.saveData) return false;
  if (env.connection?.effectiveType === "2g") return false;
  if (env.connection?.effectiveType === "slow-2g") return false;
  return true;
}
