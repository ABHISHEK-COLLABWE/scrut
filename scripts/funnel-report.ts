/**
 * Funnel report.
 *
 *   npm run funnel:report          # last 30 days
 *   DAYS=90 npm run funnel:report  # wider window
 *
 * Reads the first-party funnel events from the app's own Convex deployment —
 * no third-party analytics. Prints the counts and the step conversions that
 * answer the only questions that matter early: does anyone start, does anyone
 * come back, and does anyone pay.
 *
 * Environment: CONVEX_URL / CONVEX_ADMIN_KEY, same as the worker. The local
 * .env files are loaded so this runs beside the app without extra flags.
 */
import { config } from "dotenv";
import { data } from "@scrut/db";

const loadEnv = (options: { path: string }) => config({ ...options, quiet: true });
loadEnv({ path: ".env" });
loadEnv({ path: "apps/web/.env.local" });

const days = Math.max(1, Number(process.env.DAYS ?? 30));
const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);

let result: Awaited<ReturnType<typeof data.funnel.counts>>;
try {
  result = await data.funnel.counts(since);
} catch (err) {
  console.error(
    `Could not read funnel events from ${process.env.CONVEX_URL ?? "the configured deployment"}.`
  );
  console.error(
    "Start the local Convex dev server, or run with the production URL and admin key:\n" +
      '  CONVEX_URL=https://… CONVEX_ADMIN_KEY=… npm run funnel:report'
  );
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
const { total, counts, truncated } = result;

const order = [
  "waitlist_joined",
  "scan_started",
  "scan_completed",
  "checkout_started",
  "subscription_active",
  "subscription_updated",
] as const;

const pad = (s: string, n: number) => s.padEnd(n);

console.log(`Funnel — last ${days} day(s), since ${since.toISOString()}`);
console.log(`${total} event(s)${truncated ? " (hit the read cap — widen nothing, narrow the window)" : ""}\n`);

const width = Math.max(...order.map((name) => name.length), "event".length);
console.log(`${pad("event", width)}  count`);
for (const name of order) {
  console.log(`${pad(name, width)}  ${counts[name] ?? 0}`);
}
for (const [name, count] of Object.entries(counts)) {
  if (!(order as readonly string[]).includes(name)) {
    console.log(`${pad(name, width)}  ${count}  (unexpected)`);
  }
}

const pct = (num: number, den: number) =>
  den > 0 ? `${((num / den) * 100).toFixed(1)}%` : "—";

console.log("\nStep conversion");
console.log(`waitlist → checkout:   ${pct(counts.checkout_started ?? 0, counts.waitlist_joined ?? 0)}`);
console.log(`checkout → paid:       ${pct(counts.subscription_active ?? 0, counts.checkout_started ?? 0)}`);
console.log(`scan started → done:   ${pct(counts.scan_completed ?? 0, counts.scan_started ?? 0)}`);
console.log(`paid / scans started:  ${pct(counts.subscription_active ?? 0, counts.scan_started ?? 0)}`);
