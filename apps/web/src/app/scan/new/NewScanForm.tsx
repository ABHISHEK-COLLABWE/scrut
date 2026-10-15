"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import Icon from "@/components/Icon";
import Panel from "@/components/Panel";
import { exceedsLimit, oversizeMessage } from "@/lib/upload-limit";

type Gate = {
  scansUsed: number;
  freeLimit: number;
  trialsLeft: number;
  maxUploadMb?: number;
  paywallEnabled?: boolean;
};

interface FolderFile {
  path: string;
  file: File;
}

type Selection =
  | { kind: "zip"; file: File }
  | { kind: "folder"; name: string; files: FolderFile[] }
  | null;

type Mode = "upload" | "link";

const CHECKS = [
  { icon: "key" as const, label: "Secrets & keys", detail: "regex + entropy scan, git history" },
  { icon: "code" as const, label: "Injection flaws", detail: "SQL, command, template, XSS" },
  { icon: "lock-open" as const, label: "Auth & access", detail: "unprotected routes, missing roles" },
  { icon: "bolt" as const, label: "Resilience", detail: "rate limits, DoS posture, error leakage" },
  { icon: "layers" as const, label: "Dependencies", detail: "known advisories in your lockfile" },
  { icon: "server" as const, label: "Live exploitation", detail: "we boot the app and probe it" },
];

/** Folders we never send: they are huge and hold no source worth scanning. */
const SKIP_DIR = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "build",
  "coverage",
  ".cache",
  ".venv",
  "venv",
  "__pycache__",
]);

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function topFolder(paths: string[]): string {
  const first = paths[0] ?? "";
  const head = first.split("/")[0] ?? "";
  const shared = head && paths.every((p) => p.startsWith(`${head}/`));
  return shared ? head : "pasted-project";
}

/** Walk a dropped directory entry tree into flat relative paths. */
async function readDirectoryEntry(entry: FileSystemDirectoryEntry, prefix = ""): Promise<FolderFile[]> {
  const reader = entry.createReader();
  const out: FolderFile[] = [];

  // readEntries returns at most 100 entries per call and must be drained.
  const all: FileSystemEntry[] = [];
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve) =>
      reader.readEntries((res) => resolve(res), () => resolve([]))
    );
    if (batch.length === 0) break;
    all.push(...batch);
  }

  for (const child of all) {
    const path = prefix ? `${prefix}/${child.name}` : child.name;
    if (child.isFile) {
      const file = await new Promise<File | null>((resolve) =>
        (child as FileSystemFileEntry).file(
          (f) => resolve(f),
          () => resolve(null)
        )
      );
      if (file) out.push({ path: child.fullPath.replace(/^\//, "") || path, file });
    } else if (child.isDirectory) {
      if (SKIP_DIR.has(child.name)) continue;
      out.push(...(await readDirectoryEntry(child as FileSystemDirectoryEntry, path)));
    }
  }
  return out;
}

export default function NewScanForm() {
  const [mode, setMode] = useState<Mode>("upload");
  const [url, setUrl] = useState("");
  const [selection, setSelection] = useState<Selection>(null);
  const [gate, setGate] = useState<Gate | null>(null);
  const [phase, setPhase] = useState<"idle" | "uploading" | "queued">("idle");
  const [error, setError] = useState<string | null>(null);
  const [paywall, setPaywall] = useState(false);
  const [scanId, setScanId] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [joined, setJoined] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [oversize, setOversize] = useState(false);
  const zipRef = useRef<HTMLInputElement>(null);
  const dirRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // `webkitdirectory` has no React prop; the attribute is the only way to
    // open the picker in folder mode.
    const el = dirRef.current;
    if (el) {
      el.setAttribute("webkitdirectory", "");
      el.setAttribute("directory", "");
    }
  }, []);

  useEffect(() => {
    void fetch("/api/account")
      .then((r) => (r.ok ? r.json() : null))
      .then((d: Gate | null) => {
        if (d) {
          setGate({
            scansUsed: d.scansUsed,
            freeLimit: d.freeLimit,
            trialsLeft: d.trialsLeft,
            paywallEnabled: d.paywallEnabled,
            maxUploadMb: d.maxUploadMb,
          });
        }
      })
      .catch(() => {});
  }, []);

  function pickFolder(files: FileList | null) {
    if (!files || files.length === 0) return;
    const mapped: FolderFile[] = Array.from(files).map((f) => {
      const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath;
      return { path: rel && rel.length > 0 ? rel : f.name, file: f };
    });
    const kept = mapped.filter((m) => !m.path.split("/").some((seg) => SKIP_DIR.has(seg)));
    if (kept.length === 0) {
      setError("That folder only contains files we skip, like node_modules.");
      return;
    }
    setError(null);
    setOversize(overLimit(kept.reduce((n, k) => n + k.file.size, 0), undefined));
    setSelection({ kind: "folder", name: topFolder(kept.map((k) => k.path)), files: kept });
  }

  async function handleDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);

    const items = Array.from(e.dataTransfer.items ?? []);
    const dirEntries = items
      .map((item) => (item.webkitGetAsEntry ? item.webkitGetAsEntry() : null))
      .filter((entry): entry is FileSystemEntry => entry !== null);

    if (dirEntries.some((entry) => entry.isDirectory)) {
      const collected: FolderFile[] = [];
      for (const entry of dirEntries) {
        if (entry.isDirectory) {
          if (SKIP_DIR.has(entry.name)) continue;
          collected.push(...(await readDirectoryEntry(entry as FileSystemDirectoryEntry)));
        } else if (entry.isFile) {
          const file = await new Promise<File | null>((resolve) =>
            (entry as FileSystemFileEntry).file(
              (f) => resolve(f),
              () => resolve(null)
            )
          );
          if (file) collected.push({ path: entry.name, file });
        }
      }
      if (collected.length > 0) {
        const total = collected.reduce((n, c) => n + c.file.size, 0);
        setError(null);
        setOversize(overLimit(total));
        if (exceedsLimit(total, gate?.maxUploadMb ?? 4)) {
          setError(oversizeMessage(total, gate?.maxUploadMb ?? 4));
        }
        setSelection({
          kind: "folder",
          name: topFolder(collected.map((c) => c.path)),
          files: collected,
        });
      }
      return;
    }

    const dropped = e.dataTransfer.files?.[0];
    if (!dropped) return;
    if (dropped.name.toLowerCase().endsWith(".zip")) {
      setSelection({ kind: "zip", file: dropped });
      setError(null);
    } else if (e.dataTransfer.files.length > 0) {
      const all = Array.from(e.dataTransfer.files);
      const total = all.reduce((n, f) => n + f.size, 0);
      setSelection({
        kind: "folder",
        name: topFolder(all.map((f) => f.name)),
        files: all.map((f) => ({ path: f.name, file: f })),
      });
      setError(null);
      setOversize(overLimit(total));
      if (exceedsLimit(total, gate?.maxUploadMb ?? 4)) {
        setError(oversizeMessage(total, gate?.maxUploadMb ?? 4));
      }
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    // Link mode: hand the URL to the API; the server re-validates it (public
    // hosts only) before a scan row exists.
    if (mode === "link") {
      const trimmed = url.trim();
      if (!trimmed) {
        setError("Paste the URL of the app to attack.");
        return;
      }
      setPhase("uploading");
      try {
        const body = new URLSearchParams({ url: trimmed });
        const res = await fetch("/api/scans", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body,
        });
        const data = (await res.json()) as { ok?: boolean; scanId?: string; message?: string };
        if (!res.ok || !data.ok || !data.scanId) {
          setPhase("idle");
          setError(data.message ?? "That URL cannot be scanned.");
          return;
        }
        setPhase("queued");
        setScanId(data.scanId);
      } catch {
        setPhase("idle");
        setError("Network error. Try again.");
      }
      return;
    }

    if (!selection) return;

    // Trial gate — dormant while the paywall is disabled. The server keeps
    // enforcing its own cap, so this stays honest when the flag flips on.
    if (gate?.paywallEnabled && gate.trialsLeft <= 0) {
      setPaywall(true);
      return;
    }

    // Pre-flight: a body over the server's effective limit can never become a
    // scan — on Vercel the platform kills it before the route runs. Rejecting
    // here keeps the failure honest and does not spend a free trial.
    const totalBytes =
      selection.kind === "zip"
        ? selection.file.size
        : selection.files.reduce((n, f) => n + f.file.size, 0);
    if (exceedsLimit(totalBytes, gate?.maxUploadMb ?? 4)) {
      setError(oversizeMessage(totalBytes, gate?.maxUploadMb ?? 4));
      return;
    }

    setPhase("uploading");
    const form = new FormData();
    if (selection.kind === "zip") {
      form.append("file", selection.file);
    } else {
      for (const entry of selection.files) {
        form.append("files", entry.file);
        form.append("paths", entry.path);
      }
    }

    try {
      const res = await fetch("/api/scans", { method: "POST", body: form });
      const data = (await res.json()) as {
        ok?: boolean;
        scanId?: string;
        error?: string;
        message?: string;
        trialsLeft?: number;
        paywallEnabled?: boolean;
      };

      if (res.status === 402) {
        setPhase("idle");
        // Only raise the paywall when it is actually on; otherwise the 402 is
        // surfaced as a regular error message below.
        if (gate?.paywallEnabled) {
          setPaywall(true);
          return;
        }
        setError(data.message ?? "Free scan limit reached.");
        return;
      }
      if (!res.ok || !data.ok || !data.scanId) {
        setPhase("idle");
        setError(data.message ?? data.error ?? "Upload failed. Try again.");
        return;
      }

      setPhase("queued");
      setScanId(data.scanId);
      setGate((g) => (g ? { ...g, trialsLeft: data.trialsLeft ?? g.trialsLeft - 1 } : g));
    } catch {
      setPhase("idle");
      // The request never got a response — on the hosted platform that is
      // almost always a body over the serverless cap, which dies before the
      // route's own 413 can answer. Say that, not "network error".
      const bytes =
        selection.kind === "zip"
          ? selection.file.size
          : selection.files.reduce((n, f) => n + f.file.size, 0);
      setError(
        exceedsLimit(bytes, gate?.maxUploadMb ?? 4)
          ? oversizeMessage(bytes, gate?.maxUploadMb ?? 4)
          : "Network error. Try again."
      );
    }
  }

  const remaining = gate?.trialsLeft ?? null;
  const busy = phase === "uploading";
  // The server enforces its own limit; this only mirrors it in the copy.
  const MAX_MB = gate?.maxUploadMb ?? 4;
  /** Pre-flight check, shared by every way a selection can arrive. */
  function overLimit(bytes: number, _name?: string): boolean {
    return exceedsLimit(bytes, MAX_MB);
  }

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_320px]">
      <Panel
        label="upload"
        meta={
          gate?.paywallEnabled && remaining != null
            ? `${remaining} of ${gate?.freeLimit} free scans left`
            : undefined
        }
      >
        {phase === "queued" && scanId ? (
          <div className="flex flex-col items-start gap-3 py-6">
            <span className="flex items-center gap-2 font-display text-[15px] font-semibold text-ok">
              <Icon name="check" size={17} />
              Upload accepted — scan queued
            </span>
            <p className="font-mono text-[11.5px] text-mist">
              the report fills in as findings are confirmed
            </p>
            <Link href={`/scan/${scanId}`} className="btn btn-primary">
              Watch it live
              <Icon name="arrow-right" size={13} />
            </Link>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-3">
            {/* Mode switch: upload a project, or point the attacker at a live
                public URL. Radios styled as tabs; keyboard and SR come free. */}
            <fieldset className="flex gap-1.5">
              <legend className="sr-only">What should we attack?</legend>
              {(
                [
                  { value: "upload" as Mode, label: "Upload a project" },
                  { value: "link" as Mode, label: "Attack a live URL" },
                ]
              ).map((t) => (
                <label
                  key={t.value}
                  className="cursor-pointer"
                >
                  <input
                    type="radio"
                    name="mode"
                    value={t.value}
                    checked={mode === t.value}
                    onChange={() => setMode(t.value)}
                    className="peer sr-only"
                  />
                  <span className="inline-block rounded-[4px] border border-transparent px-3 py-1.5 font-mono text-[11px] uppercase tracking-[0.08em] text-mist transition-colors peer-checked:border-line peer-checked:bg-panel-2 peer-checked:text-fog peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-accent hover:text-fog">
                    {t.label}
                  </span>
                </label>
              ))}
            </fieldset>

            {mode === "link" ? (
              <div className="space-y-2">
                <label htmlFor="target-url" className="kicker">
                  public url
                </label>
                <input
                  id="target-url"
                  type="url"
                  required
                  className="input"
                  spellCheck={false}
                  autoComplete="off"
                  placeholder="https://your-app.example.com…"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
                <p className="font-mono text-[10.5px] leading-relaxed text-mist">
                  The AI attack loop probes this host like a real adversary —
                  only public internet URLs are accepted. Start the scan only if
                  you own the app.
                </p>
              </div>
            ) : (
            <div
              role="button"
              tabIndex={0}
              onClick={() => zipRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  zipRef.current?.click();
                }
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e) => void handleDrop(e)}
              className="dropzone cursor-pointer"
              data-dragging={dragging || undefined}
              aria-label="Upload a project folder or .zip"
            >
              <input
                ref={zipRef}
                type="file"
                accept=".zip,application/zip"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    setError(null);
                    setOversize(overLimit(f.size, f.name));
                    if (exceedsLimit(f.size, gate?.maxUploadMb ?? 4)) {
                      setError(oversizeMessage(f.size, gate?.maxUploadMb ?? 4, f.name));
                    }
                    setSelection({ kind: "zip", file: f });
                  }
                }}
                aria-label="Project archive"
              />
              <input
                ref={dirRef}
                type="file"
                multiple
                className="sr-only"
                onChange={(e) => {
                  pickFolder(e.target.files);
                  e.target.value = "";
                }}
                aria-label="Project folder"
              />

              {selection ? (
                <span className="dropzone-pad flex flex-col items-center gap-1.5 px-6 py-10">
                  <Icon name={selection.kind === "folder" ? "folder" : "file"} size={22} className={oversize ? "text-crit" : "text-fog"} />
                  <span className="font-mono text-[12.5px] text-fog">
                    {selection.kind === "folder" ? selection.name : selection.file.name}
                  </span>
                  <span className={`font-mono text-[11px] ${oversize ? "text-crit" : "text-mist"}`}>
                    {selection.kind === "folder"
                      ? `${selection.files.length} files · ${formatBytes(selection.files.reduce((n, f) => n + f.file.size, 0))}`
                      : formatBytes(selection.file.size)}
                    {oversize && ` · over the ${MAX_MB} MB limit`}
                  </span>
                </span>
              ) : (
                  <span className="dropzone-pad flex flex-col items-center gap-2 px-6 py-12">
                  <span className="kicker">start here</span>
                  <Icon name="download" size={24} className="text-accent" />
                  <span className="text-balance font-display text-[16px] font-semibold text-fog">
                    Drop your project here
                  </span>
                  <span className="max-w-sm text-[12.5px] leading-relaxed text-mist">
                    A folder or a .zip — click to browse instead. We read the source
                    and attack it the way a real adversary would.
                  </span>
                  <span className="mt-1 font-mono text-[10.5px] text-mist">
                    node_modules skipped automatically · max {MAX_MB}&nbsp;MB per project
                  </span>
                </span>
              )}
            </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {mode === "upload" && (
                <>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => dirRef.current?.click()}
                    disabled={busy}
                  >
                    <Icon name="folder" size={13} />
                    Choose a folder
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => zipRef.current?.click()}
                    disabled={busy}
                  >
                    <Icon name="file" size={13} />
                    Choose a .zip
                  </button>
                </>
              )}
              {selection && (
                <button
                  type="button"
                  className="font-mono text-[11.5px] text-mist underline underline-offset-2 hover:text-fog"
                  onClick={() => {
                    setSelection(null);
                    setOversize(false);
                    setError(null);
                  }}
                  disabled={busy}
                >
                  clear
                </button>
              )}
            </div>

            {error && (
              <p className="flex items-center gap-2 font-mono text-[11.5px] text-crit" role="alert">
                <Icon name="alert" size={13} />
                {error}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                className="btn btn-primary"
                disabled={busy || (mode === "upload" ? (!selection || oversize) : !url.trim())}
                title={oversize ? `Over the ${MAX_MB} MB limit — trim the archive first` : undefined}
              >
                {busy ? "Uploading…" : oversize ? "Too large to scan" : mode === "link" ? "Attack the URL" : "Start scan"}
              </button>
              <Link
                href="/scan/demo"
                className="font-mono text-[11.5px] text-mist underline underline-offset-2 hover:text-fog"
              >
                or watch a live demo first
              </Link>
            </div>
          </form>
        )}
      </Panel>

      <div className="space-y-3">
        <Panel label="what we check">
          <ul className="grid gap-x-4 gap-y-2.5 sm:grid-cols-2">
            {CHECKS.map((c) => (
              <li key={c.label} className="flex items-start gap-2.5">
                <Icon name={c.icon} size={14} className="mt-0.5 shrink-0 text-mist" />
                <span className="min-w-0">
                  <span className="block text-[13px] font-medium leading-tight">{c.label}</span>
                  <span className="block font-mono text-[10.5px] text-mist">{c.detail}</span>
                </span>
              </li>
            ))}
          </ul>
        </Panel>

        {gate?.paywallEnabled ? (
          <Panel label="allowance">
            <div className="flex gap-1.5" aria-hidden="true">
              {Array.from({ length: gate?.freeLimit ?? 3 }).map((_, i) => (
                <span
                  key={i}
                  className="h-2.5 flex-1 rounded-[2px]"
                  style={{
                    background: i < (remaining ?? 3) ? "var(--color-fog)" : "var(--color-line)",
                  }}
                />
              ))}
            </div>
            <p aria-live="polite" className="mt-2 font-mono text-[11px] text-mist">
              {remaining == null
                ? "loading allowance…"
                : remaining > 0
                  ? `${remaining} free ${remaining === 1 ? "scan" : "scans"} remaining · no account needed`
                  : "no free scans left"}
            </p>
          </Panel>
        ) : null}
      </div>

      {paywall && (
        <div
          className="fixed inset-0 z-50 grid place-items-center bg-fog/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Free scans used"
        >
          <div className="panel w-full max-w-md">
            <header className="panel-head">
              <h2 className="panel-label">free scans used</h2>
              <span className="panel-meta">
                {gate?.freeLimit ?? 3} / {gate?.freeLimit ?? 3}
              </span>
            </header>
            <div className="p-5">
              <p className="text-[14px] leading-relaxed">
                You&apos;ve used all your free scans. Paid tiers with unlimited scans and CI
                integration are rolling out — leave your email for early access.
              </p>

              {joined ? (
                <p className="mt-4 flex items-center gap-2 font-mono text-[12px] text-ok">
                  <Icon name="check" size={14} />
                  You&apos;re on the list.
                </p>
              ) : (
                <form
                  className="mt-4 space-y-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    await fetch("/api/waitlist", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ email, source: "paywall" }),
                    }).catch(() => {});
                    setJoined(true);
                  }}
                >
                  <label htmlFor="waitlist-email" className="kicker">
                    email
                  </label>
                  <input
                    id="waitlist-email"
                    type="email"
                    required
                    className="input"
                    spellCheck={false}
                    autoComplete="off"
                    placeholder="you@example.com…"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                  <button type="submit" className="btn btn-primary w-full">
                    Notify me
                  </button>
                </form>
              )}

              <button
                type="button"
                className="btn btn-ghost mt-3 w-full"
                onClick={() => setPaywall(false)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
