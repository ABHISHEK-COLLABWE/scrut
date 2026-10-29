import type { ScanRecord } from "./scans";

/**
 * Turn the cached scan list back into `ScanRecord`s.
 *
 * Next's data cache is JSON: `Date`s come out as ISO strings. The dashboard
 * calls `getTime()` on `createdAt` and `finishedAt` and the live timeline does
 * the same on event timestamps, so the conversion happens once here rather than
 * being trusted (or re-checked) at every render site.
 */
export function reviveScanDates(rows: ScanRecord[]): ScanRecord[] {
  return rows.map((scan) => ({
    ...scan,
    createdAt: new Date(scan.createdAt),
    startedAt: scan.startedAt ? new Date(scan.startedAt) : null,
    finishedAt: scan.finishedAt ? new Date(scan.finishedAt) : null,
    events: scan.events.map((event) => ({ ...event, ts: new Date(event.ts) })),
  }));
}
