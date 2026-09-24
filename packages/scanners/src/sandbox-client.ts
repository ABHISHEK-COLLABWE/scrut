import type { RawFinding } from "@vibesec/core";
import { bootLiveTarget, killLiveTarget, type LiveTarget } from "./live-target.js";
import { NucleiScanner } from "./nuclei.js";

// ---------------------------------------------------------------------------
// Remote DAST: run the live pass against the disposable sandbox worker
// (sandbox/README.md) instead of inside this runtime. The web app points
// DAST_SANDBOX_URL at the worker; this module is the whole client.
// ---------------------------------------------------------------------------

export interface SandboxDastResult {
  raw: RawFinding[];
  warnings: string[];
}

function zipDirectoryFallback(): never {
  throw new Error("sandbox DAST requires a zip of the repo (runner passes repoZip)");
}

/**
 * Run live DAST on the sandbox worker.
 *
 * `repoZip` is the ORIGINAL uploaded archive — the same bytes the scan row
 * holds — not a re-zip of the extracted tree, so what the sandbox boots is
 * byte-identical to what the user submitted.
 */
export async function runSandboxDast(
  sandboxUrl: string,
  repoZip: Uint8Array,
  signal?: AbortSignal
): Promise<SandboxDastResult> {
  const base = sandboxUrl.replace(/\/+$/, "");
  const warnings: string[] = [];

  const bootRes = await fetch(`${base}/boot`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ archive: Buffer.from(repoZip).toString("base64") }),
    signal,
  }).catch((err) => {
    throw new Error(`sandbox unreachable: ${String(err).slice(0, 120)}`);
  });
  if (!bootRes.ok) {
    throw new Error(`sandbox /boot failed (${bootRes.status}): ${(await bootRes.text()).slice(0, 160)}`);
  }
  const { token } = (await bootRes.json()) as { token: string };

  try {
    const attackRes = await fetch(`${base}/attack`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ paths: [], methods: ["GET", "POST"] }),
      signal,
    });
    if (!attackRes.ok) {
      throw new Error(`sandbox /attack failed (${attackRes.status})`);
    }
    const { raw, warnings: atkWarnings } = (await attackRes.json()) as {
      raw: RawFinding[];
      warnings: string[];
    };
    // Normalize provenance: these came from OUR nuclei running over THERE.
    for (const r of raw) {
      r.tool = "nuclei-sandbox";
      r.metadata = { ...r.metadata, source: "live-dast-sandbox" };
    }
    return { raw, warnings: [...warnings, ...atkWarnings] };
  } finally {
    // Best-effort teardown: the worker's own 5-minute TTL is the backstop.
    await fetch(`${base}/teardown`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(5000),
    }).catch(() => {});
  }
}

export { bootLiveTarget, killLiveTarget, NucleiScanner, zipDirectoryFallback };
export type { LiveTarget };
