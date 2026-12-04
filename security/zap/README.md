# OWASP ZAP daemon for Scrut

Upstream: <https://github.com/zaproxy/zaproxy>

ZAP is a Java application. It runs as a separate daemon; the Next.js app talks to
its JSON API. Do **not** expose the API port to the internet without an API key
and a private network / access proxy.

## Local daemon

```bash
cd security/zap
ZAP_API_KEY="$(openssl rand -hex 24)" docker compose up -d
```

The compose file binds it to `127.0.0.1:8080`. Set the same key in the app:

```bash
ZAP_BASE_URL=http://127.0.0.1:8080
ZAP_API_KEY=<that key>
```

Check it:

```bash
curl -s "http://127.0.0.1:8080/JSON/core/view/version/?apikey=$ZAP_API_KEY"
```

## Hosted app

A Vercel function cannot reach your laptop's `127.0.0.1`. Put ZAP on a private
host the function can reach (VPN, private network, or an authenticated tunnel)
and set `ZAP_BASE_URL` there. Do not publish an unauthenticated ZAP API: it can
make the daemon attack arbitrary URLs.

## Scan policy

- **Spider**: `subtreeOnly=true`, so it stays on the target host and does not
  wander onto third-party CDNs.
- **Active scan**: `ZAP_ACTIVE_SCAN=1`; exact target only, bounded by
  `ZAP_TIMEOUT_MS`. It sends real attack payloads. Only enable it on a target
  you own or have written permission to test.
- **Alerts**: mapped to findings by `riskcode` (3 high, 2 medium, 1 low,
  0 info), with CWE, URL path, parameter, attack and evidence when ZAP supplies
  them.

Passive/spider-only is the default because it is useful and much less
disruptive. A full active scan can take longer than the scan's remaining budget;
keep `ZAP_TIMEOUT_MS` inside the route's `maxDuration` (300s) and the analyst's
own budget.

## Egress and redirects

ZAP makes its own HTTP requests, so its host needs the same SSRF discipline as
the scanner: block link-local, private, and metadata ranges at the network
layer, and do not share one ZAP instance between tenants. A public target can
redirect ZAP somewhere private; `subtreeOnly` limits the spider's crawl but is
not a substitute for egress filtering. Run ZAP on a dedicated host with no
cloud metadata route.

## CI baseline

`.github/workflows/dast.yml` runs the official ZAP baseline image against
`STAGING_URL` on a schedule or manual dispatch. It is spider + passive only and
uploads the HTML/JSON report. Set the repository secret to enable it; without
the secret the job skips rather than pretending a DAST pass happened.
