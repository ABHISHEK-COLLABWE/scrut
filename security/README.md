# Orpe security stack

Orpe has two different jobs, and the tools below belong to different ones:

| Lane | Tool | What it actually checks | How it runs here |
|---|---|---|---|
| Source review | ESLint security rules, secret rules, lockfile advisories, malware lens | A repository zip | In-process, every scan |
| Live DAST | **OWASP ZAP** | A deployed public URL, after validation | Optional adapter, only for URL scans |
| Edge/runtime | **SafeLine WAF** | HTTP traffic in front of the deployment | Infrastructure, outside this process |
| Edge/runtime | **Cloudflare WAF / Turnstile** | Edge WAF rules; Turnstile bot check for the waitlist | WAF needs a custom domain; Turnstile is wired, optional |
| Mobile artifacts | **MobSF** | APK / IPA builds | Optional script, not a web-zip scanner |

## What is wired into the app

### OWASP ZAP (live DAST)

The adapter is `packages/scanners/src/zap.ts`. It is **off unless configured**:

```bash
ZAP_BASE_URL=http://127.0.0.1:8080
ZAP_API_KEY=<the key the daemon was started with>
ZAP_ACTIVE_SCAN=0          # passive/spider only; set 1 only with authorization
ZAP_TIMEOUT_MS=45000
ZAP_MAX_ALERTS=500
```

When `ZAP_BASE_URL` is set, a **URL scan** runs ZAP after the target is
validated and probed, before the AI analyst. Alerts become ordinary findings with
`tool: "zap"`, `CWE-*`, URL path, parameter, evidence and confidence. A daemon
that is unreachable is reported as a warning in the transcript; it is never
treated as a clean result.

ZAP is **not** used on uploaded archives: there is no running URL to attack.
Nuclei (the in-process/sandbox DAST path) remains separate and opt-in.

The local daemon recipe is in [`zap/README.md`](zap/README.md).

### SafeLine WAF (runtime)

SafeLine is a reverse proxy/WAF, not an npm dependency. It must sit in front of a
public hostname; see [`safeline/README.md`](safeline/README.md). It does not
change the scanner pipeline, and it must not be described as "running" until the
proxy is actually deployed and DNS points at it.

With direct uploads, SafeLine sees the JSON claim but **not the archive bytes**;
the app's ZIP validation still runs. If WAF body inspection is mandatory, set
`CHUNK_DIRECT_UPLOAD=0` and accept the slower multipart route.

### Cloudflare WAF and Turnstile (optional)

Cloudflare WAF is edge infrastructure like SafeLine: it needs a custom domain in
a Cloudflare zone. `orpe.xyz` is served directly by Vercel's nameservers today,
not a Cloudflare zone, so Cloudflare WAF is not in front of it; proxying the
domain through Cloudflare would require moving its DNS into Cloudflare.

Turnstile is the Cloudflare control that *can* be installed in the app. It is
wired into the public waitlist and stays inactive until both Turnstile keys and
`TURNSTILE_HOSTNAMES` are set. The server verifies the token with Siteverify and
checks the returned action and hostname; it fails closed on a missing allowlist
or a Siteverify outage. See [`cloudflare/README.md`](cloudflare/README.md) for
the full topology, the environment variables, and the WAF rules to apply if the
domain is moved into Cloudflare.

### MobSF (mobile)

MobSF inspects Android APKs and iOS IPAs. A web repository zip is not a mobile
artifact, so MobSF cannot replace or augment the source scanners for this
product's normal upload. The optional script and API recipe are in
[`mobsf/README.md`](mobsf/README.md).

## Upload-path security invariants

The direct-to-storage upload does not relax any of these:

- the caller must be signed in and own a scan whose status is `uploading`;
- the requested sequence is below `MAX_SEQ` and the slice size is bounded;
- a storage object is attached only after `ctx.storage.getMetadata()` confirms
  its real byte size equals the claimed size;
- duplicate `(scanId, seq)` claims delete the redundant object;
- finalize still checks contiguous slices, total size, ZIP magic and the zip
  preflight before flipping the scan to `queued`;
- `CHUNK_DIRECT_UPLOAD=0` restores the old multipart route as a kill switch.

The unavoidable trade-off of any presigned/direct upload is that a client can
PUT bytes and never claim them. That object is orphaned. Keep a storage
lifecycle/quota policy in place (or disable direct upload) if that matters more
than upload speed; the app-level cleanup cannot see objects that were never
claimed.

## Continuous checks

- `.github/workflows/ci.yml` runs typecheck, the full test suite, a production
  build and `npm audit --audit-level=high`.
- `.github/workflows/dast.yml` runs the ZAP baseline image against
  `STAGING_URL` on a schedule/manual dispatch; it skips cleanly until that
  repository secret exists.
