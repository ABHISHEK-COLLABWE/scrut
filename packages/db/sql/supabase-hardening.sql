-- Supabase hardening: the app's tables must not be reachable through the
-- Data API.
--
-- Supabase grants `anon` and `authenticated` access to every table in the
-- `public` schema, and serves that schema over PostgREST at
-- https://<ref>.supabase.co/rest/v1/. This app never uses that API — Prisma
-- connects as the `postgres` owner over TCP — but a project that only runs
-- `prisma db push` leaves those grants open. `"Scan"` holds the uploaded
-- archive of someone's project, so an exposed row is an exposed codebase.
--
-- RLS with no policies denies every row to those roles. The owner role is not
-- subject to RLS, so Prisma keeps working unchanged.
--
-- Run after `npm run db:push`, once per project:
--   npm run db:harden
--
-- Safe to re-run: `enable` is idempotent, and the revoke is guarded so the same
-- file also runs against a plain Postgres that has no `anon`/`authenticated`
-- roles (a local dev database) instead of aborting halfway through.

alter table "User" enable row level security;
alter table "Scan" enable row level security;
alter table "Finding" enable row level security;
alter table "ScanEvent" enable row level security;
alter table "WaitlistEntry" enable row level security;
alter table "Workspace" enable row level security;
alter table "ScanChunk" enable row level security;

-- Belt and braces: even with RLS on, take the grants away so a future policy
-- added in the dashboard cannot silently reopen these tables.
do $$
declare
  t text;
begin
  if exists (select 1 from pg_roles where rolname = 'anon')
     and exists (select 1 from pg_roles where rolname = 'authenticated') then
    foreach t in array array['User', 'Scan', 'Finding', 'ScanEvent', 'WaitlistEntry', 'Workspace', 'ScanChunk'] loop
      execute format('revoke all on %I from anon, authenticated', t);
    end loop;
  end if;
end
$$;
