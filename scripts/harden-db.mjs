
import "dotenv/config";
import { readFile } from "node:fs/promises";
import postgres from "postgres";

const url = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!url) {
  console.error("db:harden: neither DIRECT_URL nor DATABASE_URL is set");
  process.exit(1);
}

const sql = postgres(url, { max: 1, onnotice: () => {} });

try {
  const file = new URL("../packages/db/sql/supabase-hardening.sql", import.meta.url);
  const script = await readFile(file, "utf8");

  await sql.begin((tx) => tx.unsafe(script));

  const rows = await sql`
    select relname, relrowsecurity
    from pg_class
    where relname in ('User', 'Scan', 'Finding', 'ScanEvent', 'WaitlistEntry', 'Workspace', 'ScanChunk')
    order by 1
  `;
  // Kept in sync with the list above by tests/db-schema.test.ts — a new table
  // that skips its RLS-enable line fails the deploy's own check.
  const missing = [
    "Finding",
    "Scan",
    "ScanChunk",
    "ScanEvent",
    "User",
    "WaitlistEntry",
    "Workspace",
  ].filter(
    (name) => !rows.some((r) => r.relname === name && r.relrowsecurity)
  );
  if (missing.length) {
    console.error(`db:harden: RLS is not on for ${missing.join(", ")}`);
    process.exitCode = 1;
  } else {
    console.log(`db:harden: RLS on for ${rows.map((r) => r.relname).join(", ")}`);
  }
} catch (err) {
  console.error(`db:harden: ${err.message}`);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}
