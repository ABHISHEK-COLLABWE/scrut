#!/usr/bin/env node
// Scan a mobile build with a MobSF instance.
//
//   MOBSF_URL=http://localhost:8000 MOBSF_API_KEY=... \
//     node scripts/mobsf-scan.mjs path/to/app.apk
//
// MobSF is for APK/IPA artifacts, not a web repository zip. This script is the
// supported mobile lane because the app's upload route deliberately accepts
// only source zips.

import { readFile, writeFile } from "node:fs/promises";
import { basename, extname, resolve } from "node:path";

const [, , fileArg] = process.argv;
if (!fileArg) {
  console.error("usage: node scripts/mobsf-scan.mjs <app.apk|app.ipa>");
  process.exit(2);
}

const file = resolve(fileArg);
const ext = extname(file).toLowerCase();
const scanType = ext === ".apk" ? "apk" : ext === ".ipa" ? "ipa" : null;
if (!scanType) {
  console.error("MobSF accepts .apk or .ipa here. A web zip is not a mobile artifact.");
  process.exit(2);
}

const base = (process.env.MOBSF_URL ?? "").replace(/\/+$/, "");
const key = process.env.MOBSF_API_KEY ?? "";
if (!base || !key) {
  console.error("Set MOBSF_URL and MOBSF_API_KEY.");
  process.exit(2);
}

const timeoutRaw = Number(process.env.MOBSF_TIMEOUT_MS ?? 180_000);
const timeoutMs = Number.isFinite(timeoutRaw)
  ? Math.min(1_800_000, Math.max(30_000, timeoutRaw))
  : 180_000;
const deadline = Date.now() + timeoutMs;
const auth = { Authorization: key };

function fail(what, detail) {
  console.error(`${what}: ${detail}`.trim());
  process.exit(1);
}

async function request(url, init) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(30_000) });
  const text = await res.text();
  if (!res.ok) fail(`MobSF ${res.status}`, text.slice(0, 800));
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

const bytes = await readFile(file);
const uploadForm = new FormData();
uploadForm.append("file", new Blob([bytes]), basename(file));
const uploaded = await request(`${base}/api/v1/upload`, {
  method: "POST",
  headers: auth,
  body: uploadForm,
});
if (!uploaded.hash) fail("MobSF upload", JSON.stringify(uploaded).slice(0, 800));

const scanBody = new URLSearchParams({
  hash: uploaded.hash,
  scan_type: scanType,
  file_name: uploaded.file_name ?? basename(file),
});
await request(`${base}/api/v1/scan`, {
  method: "POST",
  headers: { ...auth, "Content-Type": "application/x-www-form-urlencoded" },
  body: scanBody,
});

let report = null;
for (;;) {
  if (Date.now() > deadline) fail("MobSF report", "timed out waiting for the scan to finish");
  const res = await fetch(`${base}/api/v1/report_json`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ hash: uploaded.hash }),
    signal: AbortSignal.timeout(30_000),
  });
  const text = await res.text();
  if (res.ok) {
    try {
      const parsed = JSON.parse(text);
      // MobSF answers 200 with an error object while the worker is still
      // analysing; that is not a report yet.
      if (!parsed || typeof parsed !== "object" || typeof parsed.error === "string") {
        // retry
      } else {
        report = parsed;
        break;
      }
    } catch {
      // A not-ready response is often HTML/plain text despite 200; retry.
    }
  }
  await new Promise((r) => setTimeout(r, 2_000));
}

const out = `mobsf-report-${uploaded.hash}.json`;
await writeFile(out, JSON.stringify(report, null, 2));
const appsec = report.appsec ?? {};
console.log(JSON.stringify({
  file: basename(file),
  scanType,
  hash: uploaded.hash,
  securityScore: appsec.security_score ?? null,
  high: appsec.high ?? null,
  warning: appsec.warning ?? null,
  info: appsec.info ?? null,
  report: out,
}, null, 2));
