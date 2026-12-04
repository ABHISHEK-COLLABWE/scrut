# SafeLine WAF in front of Scrut

Upstream: <https://github.com/chaitin/SafeLine>

SafeLine is a self-hosted reverse proxy and WAF. It is an **infrastructure**
component: the Next.js app cannot install or start it, and Vercel cannot run it.
Deploy it on a host with a public IP, point a hostname at it, and proxy to the
Scrut deployment.

## Topology

```
browser -> DNS: scrut.example.com
        -> SafeLine (TLS + WAF + rate limits)
        -> https://securoapp.vercel.app
```

Use a custom domain. Do not point a production WAF at `*.vercel.app` and expect
Vercel/Clerk canonical URLs to follow automatically.

## Install

Follow the current upstream instructions (they change more often than this
repo): <https://github.com/chaitin/SafeLine#quick-start>. The official installer
is commonly:

```bash
bash -c "$(curl -fsSLk https://waf.chaitin.com/release/latest/manager.sh)" -- --en
```

Then open the manager on `https://<server-ip>:9443`, set the admin account, and
create a site:

| Field | Value |
|---|---|
| Domain | `scrut.example.com` |
| Upstream | `https://securoapp.vercel.app` (HTTPS, port 443) |
| TLS | certificate for the custom domain |
| Protection | enable the OWASP-style rule set / CRS, bot and rate-limit rules |

Allow only the ports the proxy needs; keep the manager port off the public
internet (VPN/allowlist).

## App configuration after the proxy is live

```bash
APP_URL=https://scrut.example.com
```

Also add that origin to Clerk's allowed origins/redirect URLs. The app's
`clientIp()` trusts proxy headers, so the WAF **must** overwrite
`X-Forwarded-For` / `X-Real-IP` rather than pass client-supplied values
through. Otherwise per-IP rate limits can be spoofed.

## Rules worth enabling first

- OWASP CRS / SQL-injection, XSS, path-traversal and command-injection rules.
- Request-body limits slightly above the largest legitimate chunk (the app
  already caps at 4 MB per multipart slice).
- Rate limit `POST /api/scans` and `POST /api/scans/chunked`; do not rate-limit
  every chunk at the same rate as a page request.
- Block known scanners/bot user agents only if they are not your own ZAP lane.

## Limits

SafeLine protects traffic; it does not inspect source archives or produce
Scrut findings. It is not a substitute for ZAP (DAST) or the source scanners.

**Direct uploads bypass the WAF's body inspection.** With
`CHUNK_DIRECT_UPLOAD=1` (the default), archive slices go from the browser
straight to Convex storage, so SafeLine sees only the small JSON claim and the
`init`/finalize requests. The app still checks ZIP magic, size, entry count and
zip-bomb limits before scanning, but if your policy requires the WAF to inspect
archive bytes, set `CHUNK_DIRECT_UPLOAD=0` and accept the slower multipart route.
