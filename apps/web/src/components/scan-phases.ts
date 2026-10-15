/**
 * The pipeline stages every scan walks through, in order.
 *
 * One list, because two things read it: the landing page, which shows the
 * stages as the product's promise, and the live scan board, which lights them
 * up as they run. The demo replay and the real pipeline speak the same agent
 * vocabulary (SYSTEM / SCANNER / RT-01 / BT-02 / JUDGE), so one mapping drives
 * the stepper everywhere. PRESENCE is a side audit and does not advance it.
 */
export const SCAN_PHASES = [
  "Target acquisition",
  "Asset mapping",
  "Static analysis",
  "Runtime simulation",
  "Adversarial review",
  "Final verdict",
];

/** Derive the active phase index from transcript events. */
export function phaseFromEvents(events: Array<{ agent: string }>): number {
  let p = 0;
  for (const e of events) {
    if (e.agent === "SCANNER") p = Math.max(p, 2);
    else if (e.agent === "RT-01") p = Math.max(p, 3);
    else if (e.agent === "BT-02") p = Math.max(p, 4);
    else if (e.agent === "JUDGE") p = Math.max(p, 5);
  }
  return p;
}
