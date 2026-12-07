"use client";

import { useCallback, useEffect, useState } from "react";

/**
 * CI token manager.
 *
 * The customer mints a token here, copies it once (the server never returns it
 * again), and pastes it into a repository secret. The workflow snippet below is
 * the same call the API documents, so the copy is the integration.
 *
 * Nothing here holds a secret after the first render: the raw token lives in
 * component state only until the customer navigates away.
 */

type Token = {
  id: string;
  name: string;
  prefix: string;
  createdAt: number;
  revokedAt: number | null;
};

const INK = "#17181C";

function workflowYaml(origin: string): string {
  return `name: Scrut
on:
  pull_request:
  workflow_dispatch:

jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Pack the repository
        run: zip -qr ../project.zip . -x '.git/*' 'node_modules/*'
      - name: Start the scan
        id: start
        env:
          SCRUT_TOKEN: \${{ secrets.SCRUT_TOKEN }}
        run: |
          curl -sS -X POST "${origin}/api/ci/scan" \\
            -H "Authorization: Bearer \$SCRUT_TOKEN" \\
            -F "file=@../project.zip" > start.json
          cat start.json
          echo "id=\$(jq -r .scanId start.json)" >> "$GITHUB_OUTPUT"
      - name: Wait for the verdict
        env:
          SCRUT_TOKEN: \${{ secrets.SCRUT_TOKEN }}
        run: |
          id="\${{ steps.start.outputs.id }}"
          for i in \$(seq 1 60); do
            curl -sS "${origin}/api/ci/scan/\$id" \\
              -H "Authorization: Bearer \$SCRUT_TOKEN" > report.json
            if [ "\$(jq -r .done report.json)" = "true" ]; then break; fi
            sleep 10
          done
          echo "Critical: \$(jq -r '.counts.critical' report.json) · High: \$(jq -r '.counts.high' report.json)"
          # Fail the check on a failed run, or on any critical/high finding.
          test "\$(jq -r .failed report.json)" = "false"
          test "\$(jq -r '.counts.critical + .counts.high' report.json)" -eq 0`;
}

export default function CiTokens({ origin }: { origin: string }) {
  const [tokens, setTokens] = useState<Token[]>([]);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("GitHub Actions");
  const [minting, setMinting] = useState(false);
  const [minted, setMinted] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<"token" | "yaml" | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/ci/tokens", { cache: "no-store" });
      if (!res.ok) throw new Error("Could not load tokens.");
      const json = (await res.json()) as { tokens: Token[] };
      setTokens(json.tokens);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load tokens.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const mint = async () => {
    setMinting(true);
    setError(null);
    try {
      const res = await fetch("/api/ci/tokens", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.message ?? "Could not create a token.");
        return;
      }
      setMinted(json.token as string);
      await load();
    } catch {
      setError("Could not create a token.");
    } finally {
      setMinting(false);
    }
  };

  const revoke = async (id: string) => {
    setError(null);
    const res = await fetch("/api/ci/tokens", {
      method: "DELETE",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id }),
    });
    if (!res.ok) setError("Could not revoke that token.");
    await load();
  };

  const copy = async (what: "token" | "yaml", text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(null), 1600);
    } catch {
      setError("Copy failed — select the text and copy it manually.");
    }
  };

  const yaml = workflowYaml(origin);

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-[#E3E3DE] bg-white p-5">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em]">Create a token</h2>
        <p className="mt-1 text-[13px] leading-relaxed text-[#6B6B66]">
          A CI token starts a scan from GitHub Actions or any pipeline. It spends
          the same monthly allowance as the dashboard, and the secret is shown
          once — store it as a repository secret immediately.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={60}
            aria-label="Token name"
            className="min-w-0 flex-1 rounded-lg border border-[#E3E3DE] bg-white px-3 py-2 text-[13px] outline-none focus:border-[#B9C2D4]"
          />
          <button
            type="button"
            onClick={() => void mint()}
            disabled={minting}
            className="rounded-lg px-3.5 py-2 text-[13px] font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-60"
            style={{ background: INK }}
          >
            {minting ? "Creating…" : "Create token"}
          </button>
        </div>

        {minted && (
          <div className="mt-4 rounded-xl border border-[#CFE6BE] bg-[#F3FAEC] p-3">
            <p className="text-[12px] font-medium text-[#3E7D1F]">
              Copy this now — it is not shown again.
            </p>
            <div className="mt-2 flex items-center gap-2">
              <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap rounded-lg border border-[#DDEBD2] bg-white px-2.5 py-2 font-mono text-[12px]">
                {minted}
              </code>
              <button
                type="button"
                onClick={() => void copy("token", minted)}
                className="shrink-0 rounded-lg border border-[#CFE6BE] bg-white px-2.5 py-2 text-[12px] font-medium"
              >
                {copied === "token" ? "Copied" : "Copy"}
              </button>
            </div>
          </div>
        )}

        {error && <p className="mt-3 text-[12.5px] text-[#B3261E]">{error}</p>}
      </section>

      <section className="rounded-2xl border border-[#E3E3DE] bg-white p-5">
        <h2 className="text-[15px] font-semibold tracking-[-0.01em]">Active tokens</h2>
        {loading ? (
          <p className="mt-2 text-[13px] text-[#6B6B66]">Loading…</p>
        ) : tokens.filter((token) => !token.revokedAt).length === 0 ? (
          <p className="mt-2 text-[13px] text-[#6B6B66]">No active tokens yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-[#EFEFEA]">
            {tokens
              .filter((token) => !token.revokedAt)
              .map((token) => (
                <li key={token.id} className="flex flex-wrap items-center gap-3 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-medium">{token.name}</span>
                    <span className="block font-mono text-[11.5px] text-[#8A8A83]">
                      {token.prefix}
                    </span>
                  </span>
                  <span className="text-[11.5px] text-[#8A8A83]">
                    {new Date(token.createdAt).toLocaleDateString("en-US", {
                      month: "short",
                      day: "numeric",
                      year: "numeric",
                    })}
                  </span>
                  <button
                    type="button"
                    onClick={() => void revoke(token.id)}
                    className="rounded-lg border border-[#E3E3DE] px-2.5 py-1.5 text-[12px] font-medium text-[#B3261E] transition-colors hover:border-[#E7C5C1] hover:bg-[#FDF3F2]"
                  >
                    Revoke
                  </button>
                </li>
              ))}
          </ul>
        )}
      </section>

      <section className="rounded-2xl border border-[#E3E3DE] bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[15px] font-semibold tracking-[-0.01em]">GitHub Actions</h2>
          <button
            type="button"
            onClick={() => void copy("yaml", yaml)}
            className="rounded-lg border border-[#E3E3DE] px-2.5 py-1.5 text-[12px] font-medium"
          >
            {copied === "yaml" ? "Copied" : "Copy workflow"}
          </button>
        </div>
        <p className="mt-1 text-[13px] leading-relaxed text-[#6B6B66]">
          Save the token as the <code className="font-mono">SCRUT_TOKEN</code>{" "}
          repository secret, then add{" "}
          <code className="font-mono">.github/workflows/scrut.yml</code>:
        </p>
        <pre className="mt-3 max-h-[420px] overflow-auto rounded-xl border border-[#EFEFEA] bg-[#FAFAF7] p-3 font-mono text-[11.5px] leading-relaxed text-[#3A3A36]">
          {yaml}
        </pre>
        <p className="mt-3 text-[12.5px] leading-relaxed text-[#8A8A83]">
          The check fails on a failed run, or on any critical or high finding.
          The full report is at{" "}
          <span className="font-mono">{origin}/scan/&lt;scanId&gt;</span>.
        </p>
      </section>

      <p className="text-[12px] text-[#8A8A83]">
        Tokens are stored as a SHA-256 hash. Revoking one takes effect on the next
        request.
      </p>
    </div>
  );
}
