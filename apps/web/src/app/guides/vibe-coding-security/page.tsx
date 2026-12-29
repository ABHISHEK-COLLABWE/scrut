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
  organizationNode,
  pageMetadata,
  webPageNode,
  websiteNode,
} from "@/lib/seo";
import { advertisedUploadMb } from "@/lib/upload-limit";

/**
 * /guides/vibe-coding-security — the pillar guide.
 *
 * One primary query ("vibe coding security"). The paragraph directly under the
 * H1 is the 48-word direct answer answer engines can quote; every H2 below is
 * a real question, and the visible FAQ uses the same array as FAQPage.
 */

const PATH = "/guides/vibe-coding-security";
const TITLE = "Vibe coding security: how to secure an AI-built app — Orpe";
const DESCRIPTION =
  "Vibe coding is safe only when generated code is reviewed. The real risks, a pre-launch checklist and how to test an AI-built app before launch.";
const ANSWER =
  "Vibe coding is safe to ship only when you treat the generated code as untrusted input. The speed comes from skipping design review, so the risks concentrate in predictable places: secrets exposed to the browser, missing database row-level security, unauthenticated endpoints and unvetted dependencies. Review those before launch.";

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

const FAQ = [
  {
    q: "Is vibe coding safe for production apps?",
    a: "It can be, if generated code gets the same review as code from any other source. Production safety depends on concrete controls — secrets kept server-side, row-level security and authorization enforced on the server, inputs validated, dependencies audited — not on which tool wrote the code. Skip the review and the app is only as safe as its most exposed table or endpoint.",
  },
  {
    q: "What are the most common security mistakes in AI-generated code?",
    a: "The recurring ones are API keys exposed in browser code or git history, missing or overly broad row-level security in Supabase and similar databases, API routes and server actions that trust a user ID or role from the request, injection through unvalidated input, and dependencies added without checking a real advisory or the package itself.",
  },
  {
    q: "If I delete a leaked API key from my code, is it fixed?",
    a: "No. Treat any key that reached a browser bundle, a repository, a log or a screenshot as compromised and revoke or rotate it at the provider first. Then remove it from the code, move the call behind a server route and check what the key could reach while it was exposed. Deleting the string does not invalidate copies other people already have.",
  },
  {
    q: "Do I need a security review if I used a reputable AI coding tool?",
    a: "Yes. Reputable generators produce working code faster, but they optimise for the demo and do not know your data model, who may see which row or what a hostile request looks like. Review is about the product’s boundaries, not the tool’s reputation.",
  },
  {
    q: "Is a clean security scan proof that my app is secure?",
    a: "No. Scanners cover known patterns and probabilities: deterministic rules miss logic flaws that depend on your product rules, and AI findings can be false positives or false negatives. A clean scan means the checks that ran found nothing; it reduces risk and does not remove it.",
  },
];

const TOC = [
  { id: "what-is-vibe-coding-security", label: "What is vibe coding security?" },
  { id: "why-ai-apps-get-breached", label: "Why AI-generated apps get breached" },
  { id: "pre-launch-checklist", label: "Pre-launch checklist" },
  { id: "secure-an-ai-built-app", label: "How to secure an AI-built app" },
  { id: "where-orpe-fits", label: "Where Orpe fits" },
  { id: "can-a-scan-prove-security", label: "Can a scan prove security?" },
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
    headline: "Vibe coding security: how to secure an app built with AI",
    description: DESCRIPTION,
    datePublished: GUIDE_PUBLISHED,
    dateModified: CONTENT_MODIFIED,
    articleSection: "Security",
  }),
  breadcrumbNode([
    { name: "Home", path: "/" },
    { name: "Guides", path: "/guides" },
    { name: "Vibe coding security", path: PATH },
  ]),
  faqPageNode(FAQ, PATH)
);

export default function VibeCodingSecurityGuidePage() {
  return (
    <main className="landing min-h-screen">
      <JsonLd data={GRAPH} />
      <SiteHeader staticAuth />

      <GuideHero
        eyebrow="Guides · Security"
        title="Vibe coding security: how to secure an app built with AI"
        answer={ANSWER}
        publishedIso={GUIDE_PUBLISHED}
        updatedIso={CONTENT_MODIFIED}
        breadcrumbs={[
          { name: "Home", href: "/" },
          { name: "Guides", href: "/guides" },
          { name: "Vibe coding security" },
        ]}
      />

      <div className="guide-container guide-layout">
        <GuideToc items={TOC} />

        <article className="guide-prose">
          <h2 id="what-is-vibe-coding-security">What is vibe coding security?</h2>
          <p>
            Vibe coding security is the practice of reviewing and hardening an
            application built with AI coding tools — tools such as Lovable,
            Bolt, v0, Replit, Cursor, Claude Code, Codex or GitHub Copilot —
            before real users and real data reach it. The generator is good at
            turning a prompt into a working screen and a connected database; it
            is not accountable for what happens when a stranger sends a hostile
            request. So the review focuses on the boundaries the generator had
            no reason to defend: which secrets reach the browser, who can read
            each database row, which endpoints check authorization, how input
            reaches a query or a shell, and which packages entered the lockfile.
          </p>
          <p>
            This is not a separate discipline for AI-written code. It is the
            same review you would give a contractor’s pull request, applied at
            the three places AI code most often skips: the browser, the API
            boundary and the data layer. The threat model does not change when
            a model writes the code; only the speed at which unreviewed code
            reaches production changes.
          </p>

          <h2 id="why-ai-apps-get-breached">Why do AI-generated apps get breached?</h2>
          <p>
            AI-generated apps rarely fall to exotic attacks. They fall to a
            short list of missing controls — a key in the browser bundle, a
            table without row-level security, an endpoint that accepts a user
            ID from the request and trusts it. The model optimises for a demo
            that works on the happy path, in a single-user test, without an
            adversary. Each pattern below shows up repeatedly in AI-built
            projects because nothing in the generation loop asks about it.
          </p>

          <h3 id="secrets-in-the-browser">
            Secrets where the browser can read them
          </h3>
          <p>
            Every value shipped to a browser is public. Framework prefixes —{" "}
            <code>NEXT_PUBLIC_</code> in Next.js, <code>VITE_</code> in Vite,{" "}
            <code>REACT_APP_</code> in Create React App, <code>PUBLIC_</code>{" "}
            in Astro — inline the value into the JavaScript bundle at build
            time, where anyone can read it with browser developer tools or a
            plain request for the bundle file. AI tools put keys in those
            variables or hardcode them in a fetch call because that is the
            shortest path to a working preview: an OpenAI key in the chat
            component, a Stripe secret key in the checkout button, a Supabase{" "}
            <code>service_role</code> key in the browser client, an AWS access
            key next to the upload form.
          </p>
          <p>
            Git history is the second leak. A <code>.env</code> committed in
            the first commit and deleted in the third is still in the
            repository, and generated projects often start with no{" "}
            <code>.gitignore</code> or an incomplete one. Deleting the line
            does not revoke the key. Any credential that has reached a browser
            bundle, a public repository, a screenshot or a log should be
            treated as compromised and rotated at the provider before anything
            else.
          </p>

          <h3 id="missing-row-level-security">
            Missing or permissive row-level security
          </h3>
          <p>
            When a frontend talks to Supabase, Firebase or another
            database-backed service directly, the API key in that frontend is
            not the security boundary — the database rules are. Supabase’s
            publishable key (and the legacy <code>anon</code> key it replaces)
            is designed to be public and can only reach the rows your Row Level
            Security policies allow. If a table in the exposed{" "}
            <code>public</code> schema has RLS disabled, or has a policy like{" "}
            <code>using (true)</code> or a check that only asks whether the
            caller is signed in, every row in that table is readable — and
            often writable — by anyone who has the project URL and key.
          </p>
          <p>
            Three less obvious holes are common in AI-built Supabase projects:
            views over protected tables run with the owner’s privileges and
            ignore RLS unless they are created with{" "}
            <code>security_invoker = true</code>; <code>security definer</code>{" "}
            functions bypass RLS by design; and storage buckets are governed by
            separate policies on <code>storage.objects</code>, with public
            buckets exposing any file whose path is known.{" "}
            <Link href="/guides/supabase-security-checklist">
              The Supabase security checklist
            </Link>{" "}
            walks through the SQL for each of these.
          </p>

          <h3 id="endpoints-that-trust-the-client">
            Endpoints that trust the client
          </h3>
          <p>
            Generated backends tend to trust whatever the frontend sends.
            Typical failures: an API route reads <code>userId</code> from the
            request body instead of the session; a{" "}
            <code>PATCH /api/projects/[id]</code> handler loads the project by
            ID without checking that the caller owns it; an admin page is
            hidden in the UI but its route has no server-side role check; a
            Next.js server action checks auth in middleware but not in the
            action itself; a webhook endpoint accepts unsigned requests; a
            route uses the Supabase secret or <code>service_role</code> client
            to do the write while relying on the client to have checked
            permissions.
          </p>
          <p>
            Broken access control is consistently one of the highest-risk
            categories in the{" "}
            <a
              href="https://owasp.org/www-project-top-ten/"
              target="_blank"
              rel="noreferrer"
            >
              OWASP Top 10
            </a>
            , and it is the failure AI code is most likely to reproduce:
            authorization is a product rule about who may do what to which row,
            and the generator has never seen your product rules. The rule that
            survives review is simple: every request that reads or changes data
            re-checks the session and the resource’s owner on the server, no
            matter what the UI showed.
          </p>

          <h3 id="injection-and-unsafe-code">
            Injection and unsafe code patterns
          </h3>
          <p>
            AI models reproduce the shortest example that works, and the
            shortest examples often concatenate strings. Classic failures in
            generated apps: SQL assembled from template strings instead of
            parameterised queries; user or model output rendered with{" "}
            <code>dangerouslySetInnerHTML</code> or a Markdown renderer that
            allows raw HTML; <code>child_process.exec</code> running a command
            built from form input; file downloads that join a user-supplied
            name onto a storage path without normalising it; an “import from
            URL” feature that fetches any address the client sends, including
            cloud metadata endpoints; upload handlers that trust the file
            extension or MIME type and store the file in a public bucket.
          </p>
          <p>
            Validate at the boundary with a schema, treat every value that
            reaches a query, a shell, a filesystem path or an outbound request
            as hostile, and use the framework’s safe primitives — parameterised
            queries, React’s default escaping, an allowlist for outbound hosts
            — rather than sanitising after the fact.
          </p>

          <h3 id="unvetted-dependencies">
            Unvetted dependencies and slopsquatting
          </h3>
          <p>
            Every <code>npm install</code> or AI-suggested package is code you
            are about to run on your build machine, your server or your users’
            browsers. Models sometimes recommend packages that do not exist or
            do not quite exist under that name. Attackers have registered
            plausible names produced by assistants — the practice known as
            slopsquatting — so a typo or a hallucinated package can become a
            supply-chain compromise. Beyond that, AI-generated projects
            accumulate packages quickly, pin few versions and rarely run an
            advisory check on the lockfile.
          </p>
          <p>
            Before installing, confirm the package exists, resolves to the
            repository you expect and is the one you meant. Commit the
            lockfile, run <code>npm audit</code> (or your ecosystem’s
            equivalent) in CI, remove dependencies the app no longer uses, and
            treat install scripts from unfamiliar packages as a reason to stop.
          </p>

          <h3 id="auth-shortcuts">Auth shortcuts and leaky defaults</h3>
          <p>
            Rolling your own auth is risky when a human writes it and worse
            when a model invents it from memory. Look for tokens that are
            decoded without verifying the signature, JWT secrets left at
            example values, sessions stored in <code>localStorage</code> where
            any script injection can read them, sign-up flows that do not
            verify email ownership, OAuth callbacks with an open redirect, and
            login, one-time-code or AI endpoints with no rate limit. The last
            one is a bill as much as a breach: an unprotected route that calls
            a paid model can be looped by a stranger.
          </p>
          <p>
            Prefer a maintained auth provider and still enforce authorization
            in your own handlers; treat the provider’s session as identity, not
            as permission.
          </p>

          <h2 id="pre-launch-checklist">
            What should you check before launching a vibe-coded app?
          </h2>
          <p>
            You do not need a formal audit to catch the failures above. Work
            through the checklist in this order — secrets, data access,
            authorization, input handling, authentication, dependencies and
            deployment — and fix anything that fails before the app is shared
            with real users.
          </p>
          <div
            className="guide-table-wrap"
            role="region"
            aria-label="Pre-launch security checklist"
            tabIndex={0}
          >
            <table>
              <thead>
                <tr>
                  <th>Area</th>
                  <th>What to confirm</th>
                  <th>How to test</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Secrets</td>
                  <td>
                    Nothing secret in browser env vars, client bundles or git
                    history; any key that ever shipped is rotated.
                  </td>
                  <td>
                    Search the built bundle in developer tools for key prefixes;
                    run <code>git log -p -- .env</code> and{" "}
                    <code>gitleaks detect</code>.
                  </td>
                </tr>
                <tr>
                  <td>Data access</td>
                  <td>
                    RLS enabled on every exposed table, per-operation policies,
                    views using <code>security_invoker</code>, private storage
                    buckets unless a bucket is intentionally public.
                  </td>
                  <td>
                    Open the Supabase Security Advisor; query as{" "}
                    <code>anon</code> and as a second user.
                  </td>
                </tr>
                <tr>
                  <td>Authorization</td>
                  <td>
                    Every route, server action and webhook re-checks the
                    session and row ownership; roles and prices never come from
                    the request body.
                  </td>
                  <td>
                    Call your own API as user B with user A’s resource IDs and
                    look for any success.
                  </td>
                </tr>
                <tr>
                  <td>Input and output</td>
                  <td>
                    Parameterised queries, no raw HTML from users, schema
                    validation on request bodies, no shell, path or outbound
                    URL built from input.
                  </td>
                  <td>
                    Submit quotes, <code>&lt;script&gt;</code>, <code>../</code>{" "}
                    and internal URLs; inspect what reaches the database or the
                    logs.
                  </td>
                </tr>
                <tr>
                  <td>Auth and abuse</td>
                  <td>
                    Verified sessions, httpOnly cookies, email verification,
                    allowlisted redirects, rate limits on login, OTP and AI
                    routes.
                  </td>
                  <td>
                    Repeat login and AI calls past a reasonable limit; try a
                    callback redirect to another site.
                  </td>
                </tr>
                <tr>
                  <td>Dependencies</td>
                  <td>
                    Lockfile committed, advisories clean, every AI-suggested
                    package verified, unused packages removed.
                  </td>
                  <td>
                    Run <code>npm audit</code>; review the{" "}
                    <code>package.json</code> diff before each launch.
                  </td>
                </tr>
                <tr>
                  <td>Deployment</td>
                  <td>
                    CSP and security headers, no stack traces or <code>.env</code>{" "}
                    in production, preview URLs not indexed, least-privilege
                    keys and backups.
                  </td>
                  <td>
                    Run <code>curl -I</code> on the live URL; request a missing
                    page and read the error output.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <h2 id="secure-an-ai-built-app">
            How do you secure an app built with AI, step by step?
          </h2>
          <p>
            Start by assuming every credential that has touched the browser or
            git history is compromised, then close the data and API boundaries
            before polishing. The order matters: rotating a key takes minutes,
            while rewriting a broken authorization model after launch costs far
            more.
          </p>
          <ol>
            <li>
              <strong>Rotate exposed credentials first.</strong> Revoke and
              reissue any key that appeared in client code, a public repo, a
              log or a screenshot; give the new key the least privilege it
              needs and keep it in server-side environment variables. Removing
              the old string from source does not stop it working for whoever
              already copied it.
            </li>
            <li>
              <strong>Draw the trust boundaries.</strong> List every path from
              browser to server to database and storage. Mark where the session
              is verified, where ownership is checked and which service holds a
              secret key. Anything the browser can call directly — Data API
              tables, storage buckets, server actions, route handlers — is a
              public endpoint.
            </li>
            <li>
              <strong>Make the data layer deny by default.</strong> Enable RLS
              on every exposed table, write policies per operation with{" "}
              <code>using</code> and <code>with check</code>, make views{" "}
              <code>security_invoker</code>, lock down{" "}
              <code>security definer</code> functions and private storage
              buckets. Follow the{" "}
              <Link href="/guides/supabase-security-checklist">
                Supabase security checklist
              </Link>{" "}
              if you use Supabase; the same questions apply to Firebase rules
              and any other direct-from-client database.
            </li>
            <li>
              <strong>Re-check authorization inside every handler.</strong> Read
              the user ID from the verified session, never from the request
              body; load the resource and confirm the caller owns it; check
              roles on the server for admin actions. Middleware and hidden
              buttons are convenience, not access control.
            </li>
            <li>
              <strong>Constrain input and output.</strong> Validate request
              bodies and query parameters against a schema, use parameterised
              queries or an ORM, let the template engine escape output, and
              never pass user input to a shell, a filesystem path or an
              unrestricted outbound fetch.
            </li>
            <li>
              <strong>Audit what you installed.</strong> Keep the lockfile in
              git, run dependency advisories in CI, check that every
              AI-suggested package is the real one from the expected publisher,
              and delete what the app does not use.
            </li>
            <li>
              <strong>Attack the running app.</strong> Create two test accounts
              and try to read or change the first account’s data from the
              second. Check that errors do not leak stack traces. Then run a
              scan — <Link href="/scan/demo">Orpe’s live demo</Link> shows the
              report format, and a <Link href="/product">real scan</Link>{" "}
              checks an uploaded archive or a deployed URL.
            </li>
            <li>
              <strong>Keep it from regressing.</strong> Add secret scanning and{" "}
              <code>npm audit</code> to CI, keep keys scoped and rotated, and
              re-run the checklist whenever you add a table, a route or a
              feature with AI. Most regressions arrive as a new endpoint or a
              new table, not a change to old code.
            </li>
          </ol>

          <h2 id="where-orpe-fits">Where does Orpe fit in a vibe-coding workflow?</h2>
          <p>
            Orpe is a security review service for AI-built web apps. It is
            designed as the step between “the app works” and “share the link”:
            a second pass that looks for what the generator left open, with a
            file, a line and a fix for each finding.
          </p>
          <ul>
            <li>
              <strong>Deterministic scanners.</strong> 13 secret checks (11
              credential patterns plus committed <code>.env</code> and
              secret-file detection), 11 static-analysis rules for injection,
              XSS and unsafe filesystem or process use, 12 malicious-code
              rules, and npm advisories for every lockfile — 36 built-in checks
              plus dependency advisories. Optional gitleaks, Semgrep and Nuclei
              packs add their rule sets when enabled.
            </li>
            <li>
              <strong>AI red team, blue team and judge.</strong> The red team
              proposes up to 15 attack paths from your code and probes the
              deployed URL when you give one; the blue team tries to refute
              weak findings; the judge keeps only what the code supports.
              Multi-model agreement is recorded as corroboration, and
              unverified leads stay labelled unverified.
            </li>
            <li>
              <strong>A report you can act on.</strong> One risk score, each
              finding’s severity, file and line, exploit path, plain-English
              explanation, concrete remediation and a copyable fix prompt
              written for your stack. A presence audit also checks whether
              search engines and AI answer engines can read the app.
            </li>
            <li>
              <strong>Three inputs.</strong> A project zip up to {UPLOAD_CAP} MB
              (<code>node_modules</code>, build output and binary assets are
              skipped), a single file, or a live URL you own. All three share
              the same allowance.
            </li>
          </ul>
          <p>
            <strong>Where it stops.</strong> Orpe does not replace the review
            in this guide. It will not design your authorization model, and no
            scanner can prove an app is secure. It is most useful after you
            have rotated leaked keys and before you invite users: it catches
            the mechanical mistakes — exposed credentials, injection patterns,
            risky dependencies, attack paths across files — so your attention
            goes to the design questions a model cannot answer for you. AI
            findings are probabilistic; the{" "}
            <Link href="/legal/ai-security-disclaimer">
              AI Security Disclaimer
            </Link>{" "}
            is part of every report.
          </p>
          <p>
            <strong>Pricing and privacy.</strong> Signing in starts a{" "}
            {TRIAL_DAYS}-day free trial with {TRIAL_SCANS_PER_DAY} scans a day
            — repo archive, single file or live URL — with all AI models
            included. After the trial, Pro is ${PRO_MONTHLY_USD} a month for{" "}
            {PRO_SCANS_PER_MONTH} scans{YEARLY_CLAUSE}, billed through Dodo
            Payments and cancellable any time. The uploaded archive is deleted
            as soon as the scan finishes; the report stays until you delete it.
            The <Link href="/scan/demo">live demo</Link> is free and needs no
            account.
          </p>

          <h2 id="can-a-scan-prove-security">
            Can a security scan prove your app is safe?
          </h2>
          <p>
            No. A scan is evidence, not a guarantee. Deterministic checks find
            known patterns and signatures; static rules miss logic flaws that
            depend on your business rules; AI findings are probabilistic and
            can include false positives and false negatives. A clean report
            means the checks that ran did not find a problem — not that no
            problem exists.
          </p>
          <p>
            The same limit applies to this guide: it covers the failure modes
            that show up most often in AI-built apps, not every way an app can
            be attacked. Use the checklist, the database rules, a scan and, for
            anything handling money or sensitive personal data, a human
            security review. Then keep reviewing as the app grows, because the
            next AI-generated feature brings a new table, a new route and a new
            chance to skip a check.
          </p>
        </article>
      </div>

      <GuideFaq items={FAQ} />

      <GuideCta
        title="Review your vibe-coded app before you ship it."
        body={`Upload a project zip up to ${UPLOAD_CAP} MB, check one file or scan a live URL. Start with a ${TRIAL_DAYS}-day free trial (${TRIAL_SCANS_PER_DAY} scans a day), or open the free demo report first.`}
        actions={[
          { href: "/scan/demo", label: "See a live report" },
          { href: "/sign-up", label: `Start your ${TRIAL_DAYS}-day free trial`, variant: "secondary" },
        ]}
      />

      <SiteFooter />
    </main>
  );
}
