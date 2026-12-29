import type { Metadata } from "next";
import Link from "next/link";
import JsonLd from "@/components/JsonLd";
import SiteHeader from "@/components/SiteHeader";
import SiteFooter from "@/components/SiteFooter";
import {
  GuideCta,
  GuideFaq,
  GuideHero,
  GuideToc,
} from "@/components/guides/GuideChrome";
import { yearlyPlanAvailable } from "@/lib/billing";
import {
  PRO_MONTHLY_USD,
  PRO_SCANS_PER_MONTH,
  PRO_YEARLY_SAVINGS_USD,
  PRO_YEARLY_USD,
  TRIAL_DAYS,
  TRIAL_SCANS_PER_DAY,
} from "@/lib/pricing";
import {
  CONTENT_MODIFIED,
  GUIDE_PUBLISHED,
  articleNode,
  breadcrumbNode,
  faqPageNode,
  founderNode,
  graph,
  howToNode,
  organizationNode,
  pageMetadata,
  webPageNode,
  websiteNode,
} from "@/lib/seo";
import { advertisedUploadMb } from "@/lib/upload-limit";

/**
 * /guides/supabase-security-checklist — the Supabase child guide.
 *
 * One primary query ("Supabase security checklist"). Every SQL snippet and
 * recommendation follows the Supabase documentation as of 2026-12-29: RLS
 * with grants, security_invoker views, pinned search_path on definer
 * functions, storage.objects policies, key types and rotation. The visible
 * steps and FAQ are the same arrays that feed HowTo and FAQPage.
 */

const PATH = "/guides/supabase-security-checklist";
const TITLE = "Supabase security checklist: RLS, keys and storage — Orpe";
const DESCRIPTION =
  "Supabase security checklist: enable RLS with per-operation policies, secure views, functions, storage and keys, and test tables as anon and authenticated.";
const H1 = "Supabase security checklist: how to lock down RLS, API keys and storage";
const HEADLINE = "Supabase security checklist: RLS, API keys and storage";
const ANSWER =
  "A Supabase project is only as private as its Row Level Security. Enable RLS on every exposed table with per-operation policies, make views run as the caller, keep secret keys server-side, replace any exposed key, and put private user files in private storage buckets.";

const UPLOAD_CAP = advertisedUploadMb();
const YEARLY_AVAILABLE = yearlyPlanAvailable();
const YEARLY_CLAUSE = YEARLY_AVAILABLE
  ? `, or $${PRO_YEARLY_USD} a year (saves $${PRO_YEARLY_SAVINGS_USD})`
  : "";

export const metadata: Metadata = pageMetadata({
  path: PATH,
  title: TITLE,
  description: DESCRIPTION,
  openGraphType: "article",
});

const STEPS = [
  {
    name: "Inventory what the Data API exposes",
    text: "List every table in the public schema plus every view and function reachable with the publishable key. Anything the browser can query directly is exposed; anything only a server route touches should not be reachable with a client key.",
  },
  {
    name: "Enable RLS and fix the grants",
    text: "Enable row level security on every exposed table, revoke all privileges from anon and authenticated, then grant back only the operations each role needs. Policies are checked after grants; they do not replace them.",
  },
  {
    name: "Write one policy per operation",
    text: "Add separate select, insert, update and delete policies scoped to authenticated, with using and with check expressions that compare the row's owner column to auth.uid(). Never use using (true) or an auth.uid() is null branch on private rows.",
  },
  {
    name: "Make views run as the caller",
    text: "Create or alter every view in an exposed schema with security_invoker = true so it obeys the RLS policies of its underlying tables instead of running with the view creator's privileges.",
  },
  {
    name: "Lock down security definer functions",
    text: "Keep security definer functions out of exposed schemas, pin their search_path to an empty string and schema-qualify every name inside, then revoke execute from public, anon and authenticated and grant it only to the role that needs it.",
  },
  {
    name: "Secure buckets and API keys",
    text: "Put per-user files in a private Storage bucket, write storage.objects policies keyed to the user's folder or owner_id, keep the secret key server-side only, and rotate it immediately if it ever reached a browser or repository.",
  },
  {
    name: "Test as anon and as another user",
    text: "In a transaction, set local role to anon and then authenticated with a test user's id, and confirm reads, inserts, updates and deletes behave as the policies intend. Run the Security Advisor and keep the checks as pgTAP tests.",
  },
];

const FAQ = [
  {
    q: "Is the Supabase anon key safe to expose?",
    a: "Yes. The legacy anon key — and the publishable key (sb_publishable_...) that replaces it — is designed to ship in browser and mobile apps. It only reaches what your Row Level Security policies allow, so finding it in a bundle is not a breach by itself. If RLS is missing on an exposed table, that same key lets anyone read, edit and delete every row. The key to protect is the secret key (or legacy service_role key), which bypasses RLS.",
  },
  {
    q: "What should I do if my Supabase service_role or secret key is exposed?",
    a: "Treat the project as compromised and rotate first. In the Supabase dashboard open Settings, then API Keys, create a new secret key, replace the leaked key in every server environment, then delete the old secret key. If the leaked key is a legacy service_role key, move browser clients to a publishable key, deactivate the legacy keys and revoke the legacy JWT secret. Then close the leak path and review project logs for use you do not recognise.",
  },
  {
    q: "Does Supabase enable RLS by default?",
    a: "Do not assume it. Postgres does not turn on row level security when a table is created, and a public-schema table without RLS is readable through the Data API by anyone who has the project URL and publishable key. Confirm with select tablename, rowsecurity from pg_tables where schemaname = 'public' and fix every row where rowsecurity is false. Supabase's Security Advisor flags these tables too.",
  },
  {
    q: "Can a Supabase view bypass RLS?",
    a: "Yes. Postgres views run with the creator's permissions by default, so a view in an exposed schema can read its underlying tables without applying their RLS policies. Create views with (security_invoker = true) on Postgres 15 and newer so the view runs as the querying user, or fix an existing one with alter view public.<view> set (security_invoker = true).",
  },
  {
    q: "Do I need RLS if my app only calls Supabase from the server?",
    a: "Yes, as defense in depth. If the browser never receives a key that can reach the Data API, RLS is a second line of defence rather than the only one. But server bugs, leaked environment variables and later client-side features can open that path again, and the Data API exposes tables in the public schema by default. Enable RLS, keep grants minimal and keep secret keys on the server.",
  },
];

const TOC = [
  { id: "checklist", label: "The seven-step checklist" },
  { id: "keys", label: "API keys: publishable vs secret" },
  { id: "rls", label: "Enable RLS and write policies" },
  { id: "audit", label: "Audit every table and policy" },
  { id: "views-functions", label: "Views and security definer functions" },
  { id: "storage", label: "Storage buckets" },
  { id: "test", label: "Test RLS as anon and as a user" },
  { id: "where-orpe-fits", label: "Where Orpe fits" },
  { id: "faq", label: "Frequently asked questions" },
];

const GRAPH = graph(
  organizationNode(),
  founderNode(),
  websiteNode(),
  webPageNode({
    path: PATH,
    name: TITLE,
    description: DESCRIPTION,
    dateModified: CONTENT_MODIFIED,
  }),
  articleNode({
    path: PATH,
    headline: HEADLINE,
    description: DESCRIPTION,
    datePublished: GUIDE_PUBLISHED,
    dateModified: CONTENT_MODIFIED,
    articleSection: "Security",
  }),
  howToNode({
    path: PATH,
    name: "Supabase security checklist",
    description:
      "Secure a Supabase project: enable RLS and policies, fix grants, secure views, security definer functions, storage buckets and API keys, then test as anon and authenticated users.",
    steps: STEPS,
  }),
  breadcrumbNode([
    { name: "Home", path: "/" },
    { name: "Guides", path: "/guides" },
    { name: "Supabase security checklist", path: PATH },
  ]),
  faqPageNode(FAQ, PATH)
);

export default function SupabaseSecurityChecklistPage() {
  return (
    <main className="landing min-h-screen">
      <JsonLd data={GRAPH} />
      <SiteHeader staticAuth />

      <GuideHero
        eyebrow="Guides · Supabase"
        title={H1}
        answer={ANSWER}
        publishedIso={GUIDE_PUBLISHED}
        updatedIso={CONTENT_MODIFIED}
        breadcrumbs={[
          { name: "Home", href: "/" },
          { name: "Guides", href: "/guides" },
          { name: "Supabase security checklist" },
        ]}
      />

      <div className="guide-container guide-layout">
        <GuideToc items={TOC} />

        <article className="guide-prose">
          <p>
            Supabase puts a Postgres database, Auth, Storage and a generated
            Data API behind one project URL. That convenience is also the
            security model: the publishable key in your frontend can query any
            table the API exposes, and the only thing standing between a
            stranger and your rows is Row Level Security. This checklist covers
            what to switch on, the SQL to do it, the key mistakes that leak data
            in AI-built apps, and how to verify the result as a real signed-in
            user.
          </p>

          <h2 id="checklist">Supabase security checklist: the seven steps</h2>
          <p>
            Work through these in order. Each step is expanded with SQL below.
          </p>
          <ol className="guide-steps">
            {STEPS.map((step) => (
              <li key={step.name}>
                <strong>{step.name}.</strong> {step.text}
              </li>
            ))}
          </ol>

          <h2 id="keys">Which Supabase keys are safe to expose?</h2>
          <p>
            Supabase now issues two API key types, and they have opposite
            threat models. The legacy <code>anon</code> and{" "}
            <code>service_role</code> keys still work in existing projects but
            are being deprecated in early 2027; new projects should use the
            publishable and secret keys, and browser clients should move to the
            publishable key.
          </p>
          <div
            className="guide-table-wrap"
            role="region"
            aria-label="Supabase API key types"
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  <th>Key</th>
                  <th>Where it belongs</th>
                  <th>What it can do</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <strong>Publishable key</strong>
                    <br />
                    <code>sb_publishable_…</code>
                  </td>
                  <td>Browser, mobile app, CLI</td>
                  <td>
                    Reaches only what your RLS policies allow. Designed to be
                    public; replaces the legacy <code>anon</code> key.
                  </td>
                </tr>
                <tr>
                  <td>
                    <strong>Secret key</strong>
                    <br />
                    <code>sb_secret_…</code>
                  </td>
                  <td>Server, Edge Functions, cron jobs</td>
                  <td>
                    Bypasses RLS when the request carries no user access token.
                    Never ship it to a browser or put it in a{" "}
                    <code>NEXT_PUBLIC_</code> variable. Replaces the legacy{" "}
                    <code>service_role</code> key.
                  </td>
                </tr>
                <tr>
                  <td>
                    <strong>Legacy keys</strong>
                    <br />
                    <code>anon</code> / <code>service_role</code>
                  </td>
                  <td>Existing projects only</td>
                  <td>
                    Same access model as their replacements. Migrate browser
                    clients to a publishable key before legacy keys are retired.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p>
            Finding the publishable key (or a legacy <code>anon</code> key) in
            your JavaScript bundle is expected — it is not a secret. If someone
            can read data they should not, the bug is a missing or permissive
            RLS policy, not the key. Hiding the key does not fix it.
          </p>
          <p>
            A secret key or legacy <code>service_role</code> key is different.
            If it appeared in browser code, a public repository, a log or a
            screenshot, treat it as compromised and rotate it before anything
            else:
          </p>
          <ol>
            <li>
              Fix the path that leaked it first, so the replacement cannot leak
              the same way.
            </li>
            <li>
              In the Supabase dashboard open <strong>Settings → API Keys</strong>
              , create a new secret key, and replace the leaked key in every
              server environment.
            </li>
            <li>
              Delete the old secret key. For a legacy{" "}
              <code>service_role</code> key, move browser clients to a
              publishable key, deactivate the legacy keys and revoke the legacy
              JWT secret — deactivating legacy keys disables both the legacy{" "}
              <code>anon</code> and <code>service_role</code> keys.
            </li>
            <li>
              Review project logs and data for activity you do not recognise.
            </li>
          </ol>

          <h2 id="rls">How do I enable RLS and write policies on Supabase?</h2>
          <p>
            RLS is a Postgres feature, and two checks run before a client
            touches a table: table <em>grants</em> decide whether the role may
            run the operation, and <em>policies</em> decide which rows it
            reaches. Policies do not replace grants, and grants do not imply
            policies — set both. The SQL below protects a{" "}
            <code>public.projects</code> table where each row has a{" "}
            <code>user_id</code> column:
          </p>
          <pre className="guide-code" tabIndex={0}>
            <code>{`alter table public.projects enable row level security;

-- Start from no client access, then grant only what the app uses.
revoke all on table public.projects from anon, authenticated;
grant select, insert, update, delete on table public.projects to authenticated;

create policy "Users read their own projects"
on public.projects for select
to authenticated
using ((select auth.uid()) = user_id);

create policy "Users create their own projects"
on public.projects for insert
to authenticated
with check ((select auth.uid()) = user_id);

create policy "Users update their own projects"
on public.projects for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

create policy "Users delete their own projects"
on public.projects for delete
to authenticated
using ((select auth.uid()) = user_id);`}</code>
          </pre>
          <p>
            Four details make the difference between a policy that protects
            rows and one that only looks like it does:
          </p>
          <ul>
            <li>
              <strong>Always scope the role.</strong> A policy without a{" "}
              <code>to</code> clause applies to every role, including{" "}
              <code>anon</code>. Use <code>to authenticated</code> unless the
              rows are genuinely public.
            </li>
            <li>
              <strong>Use both clauses on writes.</strong> <code>using</code>{" "}
              filters which existing rows an update or delete can see;{" "}
              <code>with check</code> validates the row after an insert or
              update, which is what stops a user moving a row to someone else’s{" "}
              <code>user_id</code>. Update policies need both.
            </li>
            <li>
              <strong>No null shortcut.</strong> <code>auth.uid()</code> returns
              null for any request without a user ID, including every{" "}
              <code>anon</code> request. A condition like{" "}
              <code>auth.uid() is null or auth.uid() = user_id</code> is true
              for every row and hands the whole table to signed-out visitors.
            </li>
            <li>
              <strong>Wrap the helper in a subselect.</strong>{" "}
              <code>(select auth.uid())</code> evaluates once per statement
              instead of once per row, which is what Supabase’s{" "}
              <code>auth_rls_initplan</code> lint checks. Index the columns
              your policies filter on, such as <code>user_id</code>.
            </li>
          </ul>
          <p>
            A common misconception is that{" "}
            <code>alter table … force row level security</code> makes the table
            safe from privileged access. It only applies RLS to the table owner
            when that owner lacks <code>BYPASSRLS</code>. Supabase’s{" "}
            <code>postgres</code> role, the secret key and the legacy{" "}
            <code>service_role</code> key all have bypass privileges, so never
            judge your policies from the SQL editor or with a secret key.
          </p>

          <h2 id="audit">How do I check every Supabase table and policy?</h2>
          <p>
            Run these two queries in the SQL editor. The first lists every table
            in the exposed schema and whether RLS is on; the second shows every
            policy, the operation it covers, the roles it applies to and its{" "}
            <code>using</code> and <code>with check</code> expressions.
          </p>
          <pre className="guide-code" tabIndex={0}>
            <code>{`-- Any row with rowsecurity = false is unprotected.
select tablename, rowsecurity
from pg_tables
where schemaname = 'public'
order by rowsecurity, tablename;

-- Read every policy; look for missing "to" roles, using (true),
-- and policies that only check that a user is signed in.
select tablename, policyname, cmd, roles, qual, with_check
from pg_policies
where schemaname in ('public', 'storage')
order by schemaname, tablename, policyname;`}</code>
          </pre>
          <p>
            Reading the output is the fastest way to spot the usual mistakes:
            a table in <code>pg_tables</code> with <code>rowsecurity = false</code>{" "}
            (Supabase’s <code>rls_disabled_in_public</code> lint), a policy on a
            table whose RLS is off (<code>policy_exists_rls_disabled</code>), or
            a table with RLS on and no policy at all. Also run the dashboard’s{" "}
            <strong>Security Advisor</strong> (or <code>supabase db advisors</code>
            ), which bundles these database linter checks with others such as{" "}
            <code>security_definer_view</code>,{" "}
            <code>function_search_path_mutable</code> and the{" "}
            <code>auth_rls_initplan</code> performance warning.
          </p>
          <p>
            Keep in mind what the Data API exposes by default. Supabase exposes
            the <code>public</code> schema over its API; internal bookkeeping
            belongs in a schema that is not in your exposed schema list. A
            server-only helper table in <code>public</code> is one misconfigured
            grant away from being reachable with the publishable key.
          </p>

          <h2 id="views-functions">How do I secure views and security definer functions?</h2>
          <p>
            Views and functions are where RLS quietly stops applying. A Postgres
            view runs with its creator’s permissions by default, so a view in{" "}
            <code>public</code> can read a protected table without triggering
            that table’s policies. On Postgres 15 and newer, create the view
            with <code>security_invoker = true</code> so it runs as the querying
            user and the underlying RLS applies:
          </p>
          <pre className="guide-code" tabIndex={0}>
            <code>{`create view public.project_names
with (security_invoker = true)
as
select id, name
from public.projects;

-- Fix a view that already exists:
alter view public.project_names set (security_invoker = true);`}</code>
          </pre>
          <p>
            <code>security definer</code> functions have the same problem by
            design: they run with the owner’s privileges, and in a Supabase
            project that owner is <code>postgres</code>, which has{" "}
            <code>BYPASSRLS</code>. Never create one in an exposed schema.
            Keep it in a private schema, pin <code>search_path</code> to an
            empty string with every name schema-qualified, and revoke execute
            from the API roles by default:
          </p>
          <pre className="guide-code" tabIndex={0}>
            <code>{`create schema if not exists private;

create or replace function private.is_team_member(p_team_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.team_members
    where team_members.team_id = p_team_id
      and team_members.user_id = (select auth.uid())
  );
$$;

grant usage on schema private to authenticated;
revoke execute on function private.is_team_member(uuid) from public, anon, authenticated;
grant execute on function private.is_team_member(uuid) to authenticated;`}</code>
          </pre>
          <p>
            Without the pinned <code>search_path</code>, a caller can point an
            unqualified name at an object they control and have it run with the
            function owner’s privileges. Without the revoke, a function created
            in an exposed schema is callable over the Data API by{" "}
            <code>anon</code> or any signed-up user — the{" "}
            <code>anon_security_definer_function_executable</code> and{" "}
            <code>authenticated_security_definer_function_executable</code>{" "}
            lints exist for that mistake.
          </p>

          <h2 id="storage">How do I secure Supabase Storage buckets?</h2>
          <p>
            Storage is governed by RLS policies on <code>storage.objects</code>.
            Buckets are private by default; a private bucket refuses every file
            operation until a policy allows it. The standard pattern gives each
            user a folder named with their user ID and checks that folder when
            they upload:
          </p>
          <pre className="guide-code" tabIndex={0}>
            <code>{`-- Upload only into a folder named after the signed-in user.
create policy "Users upload to their own folder"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'avatars'
  and (storage.foldername(name))[1] = (select auth.jwt() ->> 'sub')
);

-- Read, list and create signed URLs only for files they own.
create policy "Users read their own files"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'avatars'
  and (select auth.jwt() ->> 'sub') = owner_id
);

create policy "Users delete their own files"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'avatars'
  and (select auth.jwt() ->> 'sub') = owner_id
);`}</code>
          </pre>
          <p>
            An upload policy does not let a user read or delete the file back —
            each operation needs its own policy. Two storage mistakes are worth
            calling out:
          </p>
          <ul>
            <li>
              <strong>Public buckets skip access control on download.</strong>{" "}
              When a bucket is public, anyone with the file’s URL can fetch it
              and policies are not checked. Use a private bucket for anything
              that belongs to one user.
            </li>
            <li>
              <strong>A bucket-wide select policy lists everything.</strong>{" "}
              A policy such as <code>using (bucket_id = &apos;avatars&apos;)</code>{" "}
              lets every client list every file in the bucket, even a public
              one. Scope the policy to the owner or to the specific folder.
            </li>
          </ul>
          <p>
            Upload restrictions such as maximum file size and allowed content
            types are configured on the bucket, not in RLS, so set those too
            before opening uploads to users.
          </p>

          <h2 id="test">How do I test Supabase RLS as anon and as a real user?</h2>
          <p>
            The SQL editor connects as <code>postgres</code>, which bypasses
            RLS. A query that returns the right rows there proves nothing about
            what the Data API returns. Test inside a transaction that switches
            role and rolls back. This mirrors the pattern Supabase uses for
            pgTAP tests: <code>set local role authenticated</code> plus{" "}
            <code>request.jwt.claim.sub</code> makes the statements run as that
            signed-in user.
          </p>
          <pre className="guide-code" tabIndex={0}>
            <code>{`-- 1. Signed in as another user: only their rows should exist.
begin;
set local role authenticated;
set local request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001';

select count(*) from public.projects;
update public.projects set name = 'changed' where user_id <> auth.uid();
delete from public.projects where user_id <> auth.uid();
insert into public.projects (name, user_id)
values ('stolen', '00000000-0000-0000-0000-000000000002');
rollback;

-- 2. Signed out: anon should see nothing and write nothing.
begin;
set local role anon;
select count(*) from public.projects;
insert into public.projects (name, user_id)
values ('anon', '00000000-0000-0000-0000-000000000001');
rollback;`}</code>
          </pre>
          <p>
            Expected results: the signed-in user sees only their own rows, and
            the update, delete and insert aimed at another user’s{" "}
            <code>user_id</code> affect zero rows or fail with an RLS error. The{" "}
            <code>anon</code> statements return zero rows or a permission error.
            If a write succeeds only because a <code>with check</code> is
            missing, the test is doing its job.
          </p>
          <p>
            One-off checks drift. Supabase supports pgTAP policy tests under{" "}
            <code>supabase/tests/</code> that run with{" "}
            <code>supabase test db</code>; committing one file per protected
            table means a later migration that drops a policy fails a test
            instead of quietly exposing data.
          </p>

          <h2 id="where-orpe-fits">Where does Orpe fit in a Supabase security review?</h2>
          <p>
            Orpe scans the code and configuration you upload, not your live
            database, so it does not replace the SQL checklist above. What it
            does catch before launch is how your app talks to Supabase and
            everything around it: a <code>service_role</code> or secret key
            hardcoded in client code or committed in <code>.env</code>, a
            Supabase URL or key moved into a <code>NEXT_PUBLIC_</code>{" "}
            variable, API routes and server actions that skip authorization
            checks, injection patterns, risky dependencies, and AI-proposed
            attack paths that chain a leaked key to your data.
          </p>
          <ul>
            <li>
              <strong>36 built-in checks plus advisories.</strong> 13 secret
              checks (11 credential patterns plus committed <code>.env</code>{" "}
              and secret-file detection), 11 static-analysis rules for
              injection, XSS and unsafe filesystem or process use, 12
              malicious-code rules, and npm advisories for every lockfile in the
              archive.
            </li>
            <li>
              <strong>AI red team, blue team and judge.</strong> The red team
              proposes up to 15 attack paths from your code and probes the
              deployed URL when you give one; the blue team tries to refute weak
              findings; the judge keeps only what the code supports. Every
              finding includes evidence and a copyable fix prompt.
            </li>
            <li>
              <strong>Three inputs, one allowance.</strong> A project zip up to{" "}
              {UPLOAD_CAP} MB (<code>node_modules</code>, build output and
              binary assets are skipped), a single file, or a live URL you own.
            </li>
          </ul>
          <p>
            Signing in starts a {TRIAL_DAYS}-day free trial with{" "}
            {TRIAL_SCANS_PER_DAY} scans a day and all AI models included. After
            the trial, Pro is ${PRO_MONTHLY_USD} a month for{" "}
            {PRO_SCANS_PER_MONTH} scans{YEARLY_CLAUSE}. The uploaded archive is
            deleted as soon as the scan finishes; the report stays until you
            delete it. AI findings are probabilistic and a clean scan is not
            proof an app is secure — see the{" "}
            <Link href="/legal/ai-security-disclaimer">AI Security Disclaimer</Link>
            . The <Link href="/scan/demo">live demo</Link> is free and needs no
            account.
          </p>

          <h2 id="related">What else should you check before launch?</h2>
          <p>
            Supabase is one boundary; the rest of the app has its own. The
            pillar guide,{" "}
            <Link href="/guides/vibe-coding-security">
              Vibe coding security: how to secure an app built with AI
            </Link>
            , covers the full pre-launch checklist from secrets in the browser
            to authentication, injection and dependencies.{" "}
            <Link href="/product">How Orpe works</Link> explains what a scan
            runs, and if you want to see the output first, the{" "}
            <Link href="/scan/demo">live demo report</Link> is a full report
            from a real scan.
          </p>
        </article>
      </div>

      <GuideFaq items={FAQ} />

      <GuideCta
        title="Run the checklist, then scan the code around it."
        body={`RLS protects the database. Orpe checks the app that talks to it: upload a project zip up to ${UPLOAD_CAP} MB, check one file or scan a live URL. Start with a ${TRIAL_DAYS}-day free trial (${TRIAL_SCANS_PER_DAY} scans a day) or open the free demo first.`}
        actions={[
          { href: "/scan/demo", label: "See a live report" },
          { href: "/product", label: "How Orpe works", variant: "secondary" },
        ]}
      />

      <SiteFooter />
    </main>
  );
}
