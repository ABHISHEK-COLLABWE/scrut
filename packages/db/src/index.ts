import { PrismaClient } from "@prisma/client";

/**
 * Normalise the connection string before the client is constructed.
 *
 * The schema reads `env("DATABASE_URL")`, but hosted Postgres integrations do
 * not agree on a name: Neon (and other Vercel Marketplace providers) inject
 * `POSTGRES_URL` / `POSTGRES_PRISMA_URL` and only sometimes `DATABASE_URL`.
 * Resolving that here means attaching a database in the Vercel dashboard is
 * enough — no manual variable renaming after the fact.
 */
function resolveDatabaseUrl(): void {
  if (process.env.DATABASE_URL?.trim()) return;
  const fallback = ["POSTGRES_PRISMA_URL", "POSTGRES_URL", "POSTGRES_URL_NON_POOLING"]
    .map((key) => process.env[key]?.trim())
    .find((value): value is string => Boolean(value));
  if (fallback) process.env.DATABASE_URL = fallback;
}
resolveDatabaseUrl();

// Single shared client; instantiated lazily so imports stay cheap in tests.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma: PrismaClient =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "production" ? ["error"] : ["error", "warn"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

export type { Scan, Finding, ScanEvent, WaitlistEntry } from "@prisma/client";
export { Prisma } from "@prisma/client";
