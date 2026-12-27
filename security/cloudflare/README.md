# Cloudflare protection for Orpe

There are three different things people mean by "the Cloudflare skill". They do
not do the same job:

| Thing | What it is | Can this app install it? |
|---|---|---|
| [cloudflare/security-audit-skill](https://github.com/cloudflare/security-audit-skill) | An agent workflow that audits source code for vulnerabilities. It does not sit in the request path. | It audits the repo; it protects nothing at runtime. |
| [Cloudflare WAF](https://developers.cloudflare.com/waf/) | Managed/custom rules at Cloudflare's edge. | Only for a **custom domain in a Cloudflare zone** you own. It cannot front `orpe.xyz` while its DNS stays on Vercel's nameservers. |
| [Cloudflare Turnstile](https://developers.cloudflare.com/turnstile/) | A bot-verification widget plus server-side Siteverify. | **Yes.** It is wired into the public waitlist in this repo. |

## What this app is

- Next.js 15 App Router on Vercel, with Convex as the datastore and Clerk for
  authentication.
- The public hostname is `https://orpe.xyz`, served by Vercel.
- `orpe.xyz` currently uses Vercel's nameservers (`ns1.vercel-dns.com` /
  `ns2.vercel-dns.com`), so Cloudflare cannot create a zone for it unless DNS is
  moved to Cloudflare. A Cloudflare-fronted zone is a DNS change, not a code
  change.
- The app already has its own layers: CSP/security headers in
  `apps/web/src/middleware.ts`, per-IP and per-account limits in
  `lib/rate-limit.ts` and `lib/arcjet.ts`, and optional SafeLine WAF
  documentation in `security/safeline/`.

## Turnstile: what is wired

The public waitlist is a cheap, unauthenticated write and a natural spam target,
so it is the surface that gets the widget. The flow is:

```
browser -> Turnstile widget -> token in POST /api/waitlist
        -> server calls Siteverify
        -> checks success + action=waitlist + hostname allowlist
        -> only then writes the row
```

Files:

- `apps/web/src/lib/turnstile.ts` — server-side Siteverify. Disabled without
  both keys; fails **closed** (503) on a missing hostname allowlist, a network
  error, or a non-2xx response.
- `apps/web/src/components/waitlist/TurnstileWidget.tsx` — explicit-render
  widget; renders nothing when no site key is configured.
- `apps/web/src/components/waitlist/WaitlistForm.tsx` — sends the token and
  resets the widget after a failed submission (tokens are single-use).
- `apps/web/src/app/api/waitlist/route.ts` — verifies before the write.
- `apps/web/src/middleware.ts` — CSP allows the Turnstile script/frame/connect
  origins.

### Enable it

Create a widget in **Cloudflare dashboard → Turnstile → Add widget**. Add every
hostname the form is served from (for example `orpe.xyz`; add
`localhost` only for local development). Then set:

```bash
NEXT_PUBLIC_TURNSTILE_SITE_KEY=0x4AAAA...
TURNSTILE_SECRET_KEY=0x4AAAA...
TURNSTILE_HOSTNAMES=orpe.xyz
```

The site key is public and is inlined at build time. The secret is server-only;
never prefix it with `NEXT_PUBLIC_`. If either key is absent, Turnstile is
skipped and `/api/protection` reports `turnstile.enabled: false`.

The hostname allowlist is mandatory when enabled. Without it a valid token from
somebody else's Turnstile site would be accepted here.

### Verify locally

```bash
npx vitest run tests/turnstile.test.ts
```

The tests cover disabled, missing token, missing allowlist, success, wrong
action, wrong hostname, unsuccessful verdict, network failure and non-2xx.
A real end-to-end check needs a real widget and token; use Cloudflare's test
keys only for wiring checks, never in production.

## WAF: what to do if you move the domain into Cloudflare

Cloudflare WAF is the layer that protects every route from SQLi/XSS/bad bots and
volumetric abuse. It is configured in the Cloudflare zone, not imported into
Next.js. `orpe.xyz` is already on the Vercel project and its canonical URLs are
set; the remaining work is a DNS move.

1. Confirm `APP_URL` is `https://orpe.xyz` and that Clerk allows the origin.
2. Add `orpe.xyz` as a zone in Cloudflare, point its nameservers at Cloudflare
   (replacing Vercel's), and recreate the Vercel DNS target (apex A records and
   `www` CNAME from `vercel domains verify orpe.xyz`) with the orange cloud
   proxy enabled.
3. Set SSL/TLS to **Full (strict)**. Vercel's certificate must be valid for the
   custom domain.
4. Enable the **Cloudflare Managed Ruleset** and the **OWASP Core Ruleset** in
   WAF → Managed rules. Start in log/override mode for a day if the scan
   traffic is noisy, then enable.
5. Add rate-limiting rules scoped to the writes, not the whole site:
   - `POST /api/waitlist` — 5 requests / 10 minutes / IP.
   - `POST /api/scans` and `POST /api/scans/chunked` — 10 requests / hour / IP.
   - Keep `GET /api/scans/*/events` (SSE) out of request-count limits; it is a
     long-lived stream, not a polling loop.
6. Exempt `POST /api/billing/webhook` from bot-fight/challenge actions. Dodo's
   server-to-server delivery cannot solve a challenge; the route still verifies
   the signature, so WAF must not break it.
7. Do not rely on the WAF to inspect archive bytes. With the default
   `CHUNK_DIRECT_UPLOAD=1`, slices go browser → Convex storage; Cloudflare sees
   the JSON claim, not the zip. The app's ZIP validation still runs. Set
   `CHUNK_DIRECT_UPLOAD=0` if body inspection is a hard requirement.
8. After the zone is live, run the app's own smoke tests through the custom
   domain, then check **Security Events** for false positives before tightening.

### Why not point WAF at the Vercel hostname?

Cloudflare only proxies hostnames in a zone you control. `orpe.xyz` uses
Vercel's nameservers today, and the underlying `*.vercel.app` deployment aliases
belong to Vercel and remain directly reachable unless you also restrict them at
Vercel. That is the same origin-bypass problem described by Cloudflare's
origin-protection guidance; this app's Vercel deployment has no origin server or
firewall for this repo to configure.

## What is deliberately not claimed

- No Cloudflare WAF rule has been applied. There is no Cloudflare zone or API
  token in this workspace; `orpe.xyz` is served directly by Vercel.
- Turnstile is wired and unit-tested, but it is inactive until the two keys and
  the hostname allowlist are set in the deployment environment.
- The Cloudflare `security-audit-skill` is an audit workflow, not a runtime
  shield. Installing it does not protect a request.
