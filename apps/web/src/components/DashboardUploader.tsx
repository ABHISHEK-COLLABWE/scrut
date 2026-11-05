"use client";

import { useState, type DragEvent, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Icon from "./Icon";
import { GREEN } from "./DashboardSidebar";
import { CHUNK_SIZE_BYTES, SLICE_ATTEMPTS } from "@/lib/upload-limit";

const INK = "#17181C";
const RED_TEXT = "#B3261E";

type Busy = "file" | "url" | null;

/**
 * The dashboard's run starters: drop the project's .zip here (or click to
 * choose one), or point the attack loop at a deployed URL. Everything is
 * re-validated server-side — magic bytes, size, URL scope, the free-scan cap —
 * and the run's id in the answer is the door to the live map.
 */
export default function DashboardUploader({ liveUrlScans }: { liveUrlScans: boolean }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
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

  function onDrop(e: DragEvent<HTMLLabelElement>) {
    e.preventDefault();
    setDragging(false);
    accept(e.dataTransfer.files?.[0] ?? null);
  }

  async function launch(kind: Exclude<Busy, null>, body: FormData) {
    setBusy(kind);
    setError(null);
    try {
      const res = await fetch("/api/scans", { method: "POST", body });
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
    } catch {
      setBusy(null);
      setError("Network error — the scan never started. Try again.");
    }
  }

  function start() {
    if (!file || busy) return;
    // Vercel caps any single request body at ~4.5 MB (413 before our code
    // runs). Above the chunk threshold the file travelles in slices through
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
   * Three server steps: init opens the scan row, each chunk stores its slice
   * as its own server-side row (duplicates are no-ops, so retries are safe),
   * finalize assembles and validates like the one-request path before the
   * scan queues. Slices travel in parallel — three workers pull from the one
   * queue, which cuts a big upload to roughly a third of its wall time versus
   * one-at-a-time — and each slice retries up to three times before the whole
   * upload gives up visibly. The response shapes match `launch`'s so the
   * navigation and error handling stay one code path.
   */
  async function launchChunked(kind: Exclude<Busy, null>, whole: File) {
    setBusy(kind);
    setError(null);
    setPct(0);
    try {
      const initRes = await fetch("/api/scans/chunked?step=init", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: whole.name, size: whole.size }),
      });
      const initData = (await initRes.json().catch(() => null)) as {
        ok?: boolean;
        scanId?: string;
        chunkBytes?: number;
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

      // Three workers, one shared queue — a stalled slice leaves two lanes
      // running instead of walking the file at the stalled one's pace.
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

      const sendSlice = async (seq: number): Promise<boolean> => {
        const start = seq * chunkBytes;
        const blob = whole.slice(start, Math.min(start + chunkBytes, whole.size));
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
      await Promise.all(Array.from({ length: Math.min(3, count) }, () => worker()));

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
    } catch {
      setBusy(null);
      setPct(null);
      setError("Network error — the scan never started. Try again.");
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
            Upgrade to Pro
          </Link>
        )}
      </form>

      {error && (
        <p className="mt-3 text-[12.5px] font-medium" style={{ color: RED_TEXT }} role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
