/**
 * Connection-string rules for the runtime client.
 *
 * The schema keeps `url = env("DIRECT_URL")` because the CLI needs a connection
 * that can run DDL. The app itself wants a *pooled* one: every serverless
 * instance opens its own connections, and a direct Postgres port (Supabase
 * 5432 on `db.<ref>.supabase.co`) hands each of them a server backend that
 * stays checked out until the instance is torn down. A hundred warm instances
 * is a hundred backends a small instance does not have.
 *
 * Supabase hands out three dials — direct, the session pooler (5432 on
 * `...pooler.supabase.com`) and the transaction pooler (6543). Only the last
 * one multiplexes per-query, which is what serverless fan-out needs.
 *
 * This module is pure so the rules can be tested without a database.
 */

const POOLER_HOST = /(^|[.-])pooler\./;

/** True when the URL points at a pooler of any mode. */
export function isPooledUrl(raw: string): boolean {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  return (
    url.port === "6543" ||
    url.searchParams.get("pgbouncer") === "true" ||
    POOLER_HOST.test(url.hostname)
  );
}

/**
 * Add the parameters Prisma needs behind a pooler, if they are missing.
 *
 * Prisma must be explicitly told when the target bounces in transaction mode
 * (Supabase 6543): prepared statements cannot survive there, so `pgbouncer=true`
 * switches to one statement per round trip. Measured on this stack, that flag
 * also stops Prisma from *reusing* pool connections — every query re-pays a
 * full TCP+TLS+auth handshake (~0.4-2s) instead of riding a warm session. So it
 * is applied ONLY on the true transaction pooler port; the session pooler (5432)
 * keeps prepared statements and, with it, pool reuse — first query pays the
 * handshake, every later query on a warm instance runs in tens of milliseconds.
 * `connection_limit=1` applies to both: one instance, one slot.
 */
export function normalizePoolerUrl(raw: string): string {
  if (!isPooledUrl(raw)) return raw;
  const url = new URL(raw);
  if (url.port === "6543" && !url.searchParams.has("pgbouncer")) {
    url.searchParams.set("pgbouncer", "true");
  }
  if (!url.searchParams.has("connection_limit")) url.searchParams.set("connection_limit", "1");
  return url.toString();
}

/**
 * Pick the string the runtime client should use.
 *
 * `DATABASE_URL` wins when it is genuinely pooled; a direct URL stored there is
 * ignored so an existing deployment keeps the connection it already had.
 * Otherwise the direct URL is used, normalised in case it is the session
 * pooler, which is what `.env.example` recommends.
 */
export function resolveRuntimeUrl(env: Record<string, string | undefined>): string | undefined {
  for (const key of ["DATABASE_URL", "POSTGRES_PRISMA_URL"]) {
    const value = env[key]?.trim();
    if (value && isPooledUrl(value)) return normalizePoolerUrl(value);
  }
  const direct = ["DIRECT_URL", "POSTGRES_URL_NON_POOLING", "POSTGRES_URL"]
    .map((key) => env[key]?.trim())
    .find((value): value is string => Boolean(value));
  return direct ? normalizePoolerUrl(direct) : undefined;
}
