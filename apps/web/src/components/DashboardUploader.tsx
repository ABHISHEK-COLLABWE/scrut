"use client";

import { useState, type DragEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Icon from "./Icon";
import { GREEN } from "./DashboardSidebar";
import { CHUNK_SIZE_BYTES, SLICE_ATTEMPTS, uploadWorkers } from "@/lib/upload-limit";
import { PRO_SCANS_PER_MONTH, TRIAL_DAYS } from "@/lib/pricing";

const INK = "#17181C";
const RED_TEXT = "#B3261E";

/**
 * How long the scan-start request may wait before the UI gives up and tells
 * the user the scan failed. A start that hangs leaves the button spinning
 * forever; the timeout turns that into an honest error the user can retry.
 */
const SCAN_START_TIMEOUT_MS = 5000;
const SCAN_START_FAILED =
  "The scan failed to start — the server did not answer in 5 seconds. Try again.";

/** Fetch with an abort timer for scan-start requests. */
async function fetchScanStart(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SCAN_START_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

type Busy = "file" | "url" | "single" | null;

/**
 * The dashboard's run starters: drop the project's .zip here (or click to
 * choose one), or point the attack loop at a deployed URL. Everything is
 * re-validated server-side — magic bytes, size, URL scope, the free-scan cap —
 * and the run's id in the answer is the door to the live map.
 */
export default function DashboardUploader({
  liveUrlScans,
  locked = false,
}: {
  liveUrlScans: boolean;
  /** True once the 7-day trial has ended without Pro: scanning is locked. */
  locked?: boolean;
}) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [singleFile, setSingleFile] = useState<File | null>(null);
  const [url, setUrl] = useState("");
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<string | null>(null);
  // Whole-upload percent while the chunked path walks the file — never shown
  // for the single-POST path, which finishes in one request.
  const [pct, setPct] = useState<number | null>(null);

  function accept(candidate: File | null) {
    if (!candidate) return;
    if (!candidate.name.toLowerCase().endsWith(".zip")) {
      setFile(null);
      setError("Only a .zip works here — pack the project folder and drop that.");
      return;
    }
    setFile(candidate);
    setError(null);
  }

  function acceptSingle(candidate: File | null) {
    if (!candidate) return;
    if (candidate.size === 0) {
      setSingleFile(null);
      setError("That file is empty.");
      return;
    }
    if (candidate.size > CHUNK_SIZE_BYTES) {
      setSingleFile(null);
      setError(
        `Single-file checks are limited to ${Math.floor(CHUNK_SIZE_BYTES / (1024 * 1024))} MB — zip the project instead.`
      );
      return;
    }
    setSingleFile(candidate);
    setError(null);
  }

  function startSingle() {
    if (!singleFile || busy) return;
    const body = new FormData();
    body.append("kind", "file");
    body.append("file", singleFile);
    void launch("single", body, "?kind=file");
  }

  function onDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setDragging(false);
    accept(e.dataTransfer.files?.[0] ?? null);
  }

  async function launch(kind: Exclude<Busy, null>, body: FormData, query = "") {
    setBusy(kind);
    setError(null);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SCAN_START_TIMEOUT_MS);
    try {
      // Keep the plain endpoint literal for every normal start; only the
      // single-file check carries a query flag.
      const res = query
        ? await fetch(`/api/scans${query}`, { method: "POST", body, signal: controller.signal })
        : await fetch("/api/scans", { method: "POST", body, signal: controller.signal });
      const data = (await res.json().catch(() => null)) as
        | { ok?: boolean; scanId?: string; error?: string; message?: string }
        | null;
      if (!res.ok || !data?.ok || !data.scanId) {
        setBusy(null);
        setError(data?.message ?? data?.error ?? "The scan could not start — try again.");
        return;
      }
      // Accepted: the mind map takes it from here and streams this run live.
      router.push(`/scan/${data.scanId}`);
    } catch (err) {
      setBusy(null);
      setError(
        controller.signal.aborted
          ? SCAN_START_FAILED
          : "Network error — the scan never started. Try again."
      );
    } finally {
      clearTimeout(timer);
    }
  }

  function start() {
    if (!file || busy) return;
    // Vercel caps any single request body at ~4.5 MB (413 before our code
    // runs). Above the chunk threshold the file travels in slices through
    // /api/scans/chunked; below it the one-request path stays exactly as it
    // was — including on mobile, where the flow is unchanged.
    if (file.size > CHUNK_SIZE_BYTES) {
      void launchChunked("file", file);
      return;
    }
    const body = new FormData();
    body.append("file", file);
    void launch("file", body);
  }

  /**
   * Chunked upload for projects the platform's body cap would refuse whole.
   * Three server steps: init opens the scan row, each chunk appends at a
   * strict byte offset (an interrupted transfer resumes where it stopped),
   * finalize runs the same zip validations as the one-request path and only
   * then queues the scan. The response shapes match `launch`'s so the
   * navigation and error handling stay one code path.
   */
  /**
   * Chunked upload for projects the platform's body cap would refuse whole.
   * init opens the scan row; url + chunk put each slice in storage (duplicates
   * are no-ops, so retries are safe); finalize assembles and validates like the
   * one-request path before the scan queues. Slices travel in parallel — 3-6
   * workers pull from the one queue — and each slice retries up to five times
   * before the whole upload gives up visibly. The response shapes match `launch`'s so the
   * navigation and error handling stay one code path.
   */
  async function launchChunked(kind: Exclude<Busy, null>, whole: File) {
    setBusy(kind);
    setError(null);
    setPct(0);
    try {
      let initRes: Response;
      try {
        initRes = await fetchScanStart("/api/scans/chunked?step=init", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: whole.name, size: whole.size }),
        });
      } catch (err) {
        setBusy(null);
        setPct(null);
        setError(
          err instanceof DOMException && err.name === "AbortError"
            ? SCAN_START_FAILED
            : "Network error — the scan never started. Try again."
        );
        return;
      }
      const initData = (await initRes.json().catch(() => null)) as {
        ok?: boolean;
        scanId?: string;
        chunkBytes?: number;
        directUpload?: boolean;
        error?: string;
        message?: string;
      } | null;
      if (!initRes.ok || !initData?.ok || !initData.scanId || !initData.chunkBytes) {
        setBusy(null);
        setPct(null);
        setError(initData?.message ?? initData?.error ?? "The scan could not start — try again.");
        return;
      }
      const scanId = initData.scanId;
      const chunkBytes = initData.chunkBytes;
      const count = Math.ceil(whole.size / chunkBytes);
      let direct = initData.directUpload === true;

      // One shared queue; a stalled slice leaves the other lanes running. The
      // direct path can afford more lanes because the browser uploads straight
      // to storage and only a tiny object id comes back through the function.
      // The multipart fallback stays three-wide so it cannot multiply the
      // server's per-invocation 3.5 MB buffers.
      const workers = Math.min(uploadWorkers(whole.size, direct), count);
      let nextSeq = 0;
      let landedBytes = 0;
      let dead = false;
      let deadWord = "";
      const fail = (message: string) => {
        if (dead) return;
        dead = true;
        deadWord = message;
        setBusy(null);
        setPct(null);
        setError(message);
      };

      // Retiring the row is the LAST word, not the first. Left alone an
      // abandoned upload says "uploading", and the dashboard reads a dead
      // transfer as a scan that has not started yet — but the server, not a
      // stalled worker, decides whether the archive is whole.
      const retire = () =>
        fetch("/api/scans/chunked?step=abort", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ scanId }),
        }).catch(() => {});

      // A slice that fails its last attempt must be fatal AND explained: the
      // silent `return false` used to leave the upload limping into finalize
      // with a hole in it, and the user got a "pieces are missing" error for a
      // transfer they never saw fail.
      const giveUp = () => fail("The upload kept dropping — your connection lost the archive. Try again.");

      /**
       * Direct path: mint a one-object URL, PUT the slice to storage, then let
       * the server attach the returned storage id. The old route received the
       * bytes and forwarded them, so this removes a full second crossing of
       * the same 3.5 MB. A failed claim is retried with the SAME storage id;
       * a failed upload gets a fresh URL on the next attempt.
       */
      const sendDirectSlice = async (
        seq: number,
        blob: Blob
      ): Promise<boolean | "fallback"> => {
        for (let attempt = 1; attempt <= SLICE_ATTEMPTS; attempt++) {
          if (dead) return false;
          const backoff = Math.min(400 * 2 ** (attempt - 1), 6000);
          try {
            const mintRes = await fetch("/api/scans/chunked?step=url", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ scanId, seq, size: blob.size }),
            });
            if (!mintRes.ok) {
              if (
                (mintRes.status === 429 || mintRes.status >= 500) &&
                attempt < SLICE_ATTEMPTS
              ) {
                await pause(backoff);
                continue;
              }
              // Direct storage unavailable (or blocked). The multipart route
              // still goes through the function; switch this upload to it
              // rather than failing a transfer the old path can finish.
              if ([403, 404, 405, 503].includes(mintRes.status)) return "fallback";
              const data = (await mintRes.json().catch(() => null)) as {
                message?: string;
                error?: string;
              } | null;
              fail(data?.message ?? data?.error ?? "The upload was interrupted — try again.");
              return false;
            }
            const mint = (await mintRes.json().catch(() => null)) as {
              url?: string;
            } | null;
            if (!mint?.url) throw new Error("no upload URL");

            const upRes = await fetch(mint.url, {
              method: "POST",
              headers: { "Content-Type": "application/zip" },
              body: blob,
            });
            if (!upRes.ok) {
              if (
                (upRes.status === 429 || upRes.status >= 500) &&
                attempt < SLICE_ATTEMPTS
              ) {
                await pause(backoff);
                continue;
              }
              // A storage origin that refuses the PUT (CORS is a thrown
              // TypeError, handled below) is not a reason to lose the upload.
              if ([400, 403, 404, 405].includes(upRes.status)) return "fallback";
              fail("Storage refused that slice — try the upload again.");
              return false;
            }
            const stored = (await upRes.json().catch(() => null)) as {
              storageId?: string;
            } | null;
            if (!stored?.storageId) throw new Error("storage id missing");

            // The bytes are safe now; only the metadata can still fail. Retry
            // this small request before asking the browser for the bytes again.
            for (let claimAttempt = 1; claimAttempt <= SLICE_ATTEMPTS; claimAttempt++) {
              const claimRes = await fetch(
                `/api/scans/chunked?step=chunk&scanId=${encodeURIComponent(scanId)}`,
                {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    scanId,
                    seq,
                    storageId: stored.storageId,
                    size: blob.size,
                  }),
                }
              );
              if (claimRes.ok) return true;
              if (
                (claimRes.status === 429 || claimRes.status >= 500) &&
                claimAttempt < SLICE_ATTEMPTS
              ) {
                await pause(Math.min(400 * 2 ** (claimAttempt - 1), 6000));
                continue;
              }
              // Missing/blocked claim function: re-send this one slice through
              // the multipart fallback instead of abandoning the archive.
              if ([400, 403, 404, 405].includes(claimRes.status)) return "fallback";
              const data = (await claimRes.json().catch(() => null)) as {
                message?: string;
                error?: string;
              } | null;
              fail(data?.message ?? data?.error ?? "The upload was interrupted — try again.");
              return false;
            }
            giveUp();
            return false;
          } catch {
            // CORS/preflight failures and DNS errors arrive as TypeError, not
            // an HTTP status. Fall back once instead of burning every retry.
            if (attempt === 1) return "fallback";
            if (attempt === SLICE_ATTEMPTS) {
              giveUp();
              return false;
            }
            await pause(backoff);
          }
        }
        return false;
      };

      const sendSlice = async (seq: number): Promise<boolean> => {
        const start = seq * chunkBytes;
        const blob = whole.slice(start, Math.min(start + chunkBytes, whole.size));
        if (direct) {
          const sent = await sendDirectSlice(seq, blob);
          if (sent !== "fallback") return sent;
          // One bad lane switches the rest of THIS upload to the multipart
          // route; slices already in flight still finish on their own.
          direct = false;
        }

        for (let attempt = 1; attempt <= SLICE_ATTEMPTS; attempt++) {
          if (dead) return false;
          // Backoff doubles: on a link that is collapsing, a slice retried
          // 300 ms later is retried into the same congestion.
          const backoff = Math.min(400 * 2 ** (attempt - 1), 6000);
          try {
            const body = new FormData();
            body.append("scanId", scanId);
            body.append("seq", String(seq));
            body.append("file", blob, "chunk");
            const res = await fetch(
              `/api/scans/chunked?step=chunk&scanId=${encodeURIComponent(scanId)}`,
              { method: "POST", body }
            );
            if (res.ok) return true; // fresh READY or duplicate-received, both are landed
            if (res.status === 429 || res.status >= 500) {
              if (attempt === SLICE_ATTEMPTS) {
                giveUp();
                return false;
              }
              await pause(backoff);
              continue;
            }
            // 4xx from the server itself: retrying cannot heal a refusal.
            const data = (await res.json().catch(() => null)) as { message?: string; error?: string } | null;
            fail(data?.message ?? data?.error ?? "The upload was interrupted — try again.");
            return false;
          } catch {
            // Transport failure: the server never answered. The slice may or
            // may not have landed — its (scanId, seq) uniqueness makes either
            // outcome safe, so just retry.
            if (attempt === SLICE_ATTEMPTS) {
              giveUp();
              return false;
            }
            await pause(backoff);
          }
        }
        return false;
      };

      function pause(ms: number) {
        return new Promise((r) => setTimeout(r, ms));
      }

      const worker = async () => {
        for (;;) {
          if (dead) return;
          const seq = nextSeq++;
          if (seq >= count) return;
          const landed = await sendSlice(seq);
          if (!landed) return; // failed (fail() already showed why) or superseded
          landedBytes += Math.min(chunkBytes, whole.size - seq * chunkBytes);
          setPct(Math.min(99, Math.floor((landedBytes / whole.size) * 100)));
        }
      };
      await Promise.all(Array.from({ length: workers }, () => worker()));

      // Finalize ALWAYS. A slice whose response never arrived still landed —
      // the bytes are on the server, keyed by position — so a stalled worker is
      // a report about this browser's network, not about the archive. The
      // server is the only one who knows whether the pieces are all there, and
      // this is the call that turns "37 MB arrived, one ACK lost" into a scan
      // instead of a row parked at "uploading" forever.
      setPct(null);
      const finRes = await fetch("/api/scans/chunked?step=finalize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scanId }),
      });
      const finData = (await finRes.json().catch(() => null)) as {
        ok?: boolean;
        scanId?: string;
        error?: string;
        message?: string;
      } | null;
      if (!finRes.ok || !finData?.ok) {
        // Genuinely incomplete (or signed out): retire the row so it stops
        // claiming to be a scan that is about to start.
        await retire();
        setBusy(null);
        setError(
          finData?.message ??
            finData?.error ??
            deadWord ??
            "The scan could not start — try again."
        );
        return;
      }
      // Accepted: the mind map takes it from here — including when a lane had
      // already reported the transfer dead, which is exactly the case above.
      setError(null);
      router.push(`/scan/${scanId}`);
    } catch (err) {
      setBusy(null);
      setPct(null);
      setError(
        err instanceof DOMException && err.name === "AbortError"
          ? SCAN_START_FAILED
          : "Network error — the scan never started. Try again."
      );
    }
  }

  function startUrl(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || !liveUrlScans) return;
    const raw = url.trim();
    if (!raw) {
      setError("Paste the public URL you want scanned.");
      return;
    }
    // The URL parser percent-encodes spaces instead of failing, so "not a url"
    // would otherwise become a request to a host that cannot exist.
    if (/\s/.test(raw)) {
      setError("That is not a valid URL.");
      return;
    }
    // Accept "myapp.com" as https://myapp.com; the server still owns the
    // authoritative check (scheme, private hosts, DNS corner cases).
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
    let target: URL;
    try {
      target = new URL(withScheme);
    } catch {
      setError("That is not a valid URL.");
      return;
    }
    if (target.protocol !== "http:" && target.protocol !== "https:") {
      setError("Only http(s) URLs can be scanned.");
      return;
    }
    const body = new FormData();
    body.append("url", target.toString());
    void launch("url", body);
  }

  if (locked) {
    return (
      <section className="mb-4 rounded-xl border border-[#E7E7E3] bg-white p-5 shadow-[0_1px_2px_rgba(20,20,15,0.04)]">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="text-[14px] font-semibold text-[#18181B]">
              Your {TRIAL_DAYS}-day free trial has ended
            </p>
            <p className="mt-1 text-[12.5px] leading-relaxed text-[#6B6B66]">
              Scanning is locked until you purchase Pro. Pro unlocks repo,
              single-file and live URL scans — {PRO_SCANS_PER_MONTH} scans a
              month.
            </p>
          </div>
          <Link
            href="/#pricing"
            className="inline-flex shrink-0 items-center justify-center rounded-lg px-4 py-2 text-[13px] font-semibold text-white transition-opacity hover:opacity-90"
            style={{ background: GREEN }}
          >
            Purchase Pro
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="mb-4 rounded-xl border border-[#E7E7E3] bg-white p-4 shadow-[0_1px_2px_rgba(20,20,15,0.04)]">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={onDrop}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg border border-dashed border-[#DCDCD6] px-4 py-3 transition-colors hover:border-[#B9B9B2]"
          style={dragging ? { borderColor: INK, background: "#F6F6F3" } : undefined}
        >
          <input
            type="file"
            accept=".zip"
            className="sr-only"
            onChange={(e) => {
              accept(e.target.files?.[0] ?? null);
              e.target.value = "";
            }}
          />
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-[#E7E7E3] text-[#4B4B47]">
            <Icon name="arrow-down" size={14} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13.5px] font-semibold text-[#18181B]">
              {file ? file.name : "Drop your project"}
            </span>
            <span className="block text-[12px] text-[#8A8A83]">
              {file
                ? `${(file.size / (1024 * 1024)).toFixed(1)} MB — set to scan`
                : "drag the .zip here, or click to choose a .zip"}
            </span>
          </span>
        </label>
        <button
          type="button"
          onClick={start}
          disabled={!file || busy !== null}
          className="shrink-0 rounded-lg px-4 py-2 text-[13px] font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          style={{ background: INK }}
        >
          {busy === "file" ? (pct !== null ? `Uploading ${pct}%…` : "Starting…") : "Start scan"}
        </button>
      </div>

      {/* The second door: attack the deployed app instead of the archive. */}
      <form
        onSubmit={startUrl}
        className="mt-3 flex flex-col gap-3 border-t border-[#EFEFEB] pt-3 sm:flex-row sm:items-center"
      >
        <label className="flex min-w-0 flex-1 cursor-text items-center gap-3 rounded-lg border border-[#E7E7E3] px-4 py-3 transition-colors hover:border-[#B9B9B2] focus-within:border-[#B9B9B2]">
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-[#E7E7E3] text-[#4B4B47]">
            <Icon name="target" size={14} />
          </span>
          <span className="min-w-0 flex-1">
            <input
              type="text"
              inputMode="url"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                if (error) setError(null);
              }}
              placeholder="https://your-app.com"
              aria-label="Live URL to scan"
              spellCheck={false}
              autoComplete="url"
              disabled={!liveUrlScans}
              className="block w-full bg-transparent font-mono text-[13px] font-medium text-[#18181B] outline-none placeholder:text-[#A8A8A1] disabled:cursor-not-allowed disabled:text-[#8A8A83]"
            />
            <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12px] text-[#8A8A83]">
              {!liveUrlScans && (
                <span
                  className="rounded-full px-1.5 py-[1px] text-[10px] font-bold tracking-[0.08em]"
                  style={{ background: "#ECF7DF", color: "#3E7D1F" }}
                >
                  PRO
                </span>
              )}
              {liveUrlScans
                ? "Attack a deployed app — public http(s) hosts only"
                : "Live URL scans are part of Pro"}
            </span>
          </span>
        </label>
        {liveUrlScans ? (
          <button
            type="submit"
            disabled={!url.trim() || busy !== null}
            className="shrink-0 rounded-lg border border-[#DCDCD6] px-4 py-2 text-[13px] font-semibold text-[#18181B] transition-colors hover:border-[#B9B9B2] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy === "url" ? "Attacking…" : "Attack URL"}
          </button>
        ) : (
          <Link
            href="/#pricing"
            className="inline-flex shrink-0 items-center justify-center rounded-lg px-4 py-2 text-[13px] font-semibold text-white transition-opacity hover:opacity-90"
            style={{ background: GREEN }}
          >
            Start your trial
          </Link>
        )}
      </form>

      {/* The third door: check one source file on its own. Packed as a
          one-file archive server-side; allowed during the trial and on Pro,
          and it spends one slot of the same daily/monthly allowance as every
          other scan. */}
      <div className="mt-3 flex flex-col gap-3 border-t border-[#EFEFEB] pt-3 sm:flex-row sm:items-center">
        <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg border border-[#E7E7E3] px-4 py-3 transition-colors hover:border-[#B9B9B2]">
          <input
            type="file"
            className="sr-only"
            onChange={(e) => {
              acceptSingle(e.target.files?.[0] ?? null);
              e.target.value = "";
            }}
          />
          <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-[#E7E7E3] text-[#4B4B47]">
            <Icon name="file" size={14} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[13.5px] font-semibold text-[#18181B]">
              {singleFile ? singleFile.name : "Check one file"}
            </span>
            <span className="block text-[12px] text-[#8A8A83]">
              {singleFile
                ? `${(singleFile.size / 1024).toFixed(1)} KB — set to check`
                : "is this particular file vulnerable? choose a source file"}
            </span>
          </span>
        </label>
        <button
          type="button"
          onClick={startSingle}
          disabled={!singleFile || busy !== null}
          className="shrink-0 rounded-lg border border-[#DCDCD6] px-4 py-2 text-[13px] font-semibold text-[#18181B] transition-colors hover:border-[#B9B9B2] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy === "single" ? "Checking…" : "Check file"}
        </button>
      </div>

      {error && (
        <p className="mt-3 text-[12.5px] font-medium" style={{ color: RED_TEXT }} role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
