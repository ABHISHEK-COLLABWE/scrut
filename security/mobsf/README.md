# MobSF for mobile artifacts

Upstream: <https://github.com/MobSF/Mobile-Security-Framework-MobSF>

**MobSF does not scan a web repository zip.** It analyzes Android APK/AAB and
iOS IPA artifacts (plus mobile source trees in some modes). Scrut's normal upload
is a web source zip, so MobSF is a separate mobile lane, not part of the web
pipeline.

## Run the scanner

```bash
docker run -it --rm -p 8000:8000 \
  opensecurity/mobile-security-framework-mobsf:latest
```

Open <http://localhost:8000>, create an API key in the UI, then:

```bash
export MOBSF_URL=http://localhost:8000
export MOBSF_API_KEY=<key>
node scripts/mobsf-scan.mjs path/to/app.apk
node scripts/mobsf-scan.mjs path/to/app.ipa
```

The script prints the MobSF JSON report path/score and a compact finding summary.
It is deliberately a CLI/CI tool: putting mobile binaries into the web upload
route would change the product's accepted format, storage and scan semantics.

## API shape

1. `POST /api/v1/upload` - multipart `file`, header `Authorization: <key>`.
2. `POST /api/v1/scan` - form `hash`, `scan_type=apk|ipa`, `file_name`.
3. `POST /api/v1/report_json` - form `hash`.

MobSF versions differ in report readiness; the script polls and retries rather
than pretending a 202/empty body is a completed scan.
