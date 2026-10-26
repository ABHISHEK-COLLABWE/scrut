"use client";

import { useRef, useState, type DragEvent } from "react";
import { useRouter } from "next/navigation";
import Icon from "./Icon";

const INK = "#17181C";
const RED_TEXT = "#B3261E";

/**
 * The dashboard's own run starter: drop the project's .zip here (or click to
 * choose one), then Start scan — the product's one zip door. Everything else
 * is re-validated server-side — magic bytes, size, dedupe, the free-scan cap —
 * and the run's id in the answer is the door to the live map.
 */
export default function DashboardUploader() {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  async function start() {
    if (!file || busy) return;
    setBusy(true);
    setError(null);
    const body = new FormData();
    body.append("file", file);
    try {
      const res = await fetch("/api/scans", { method: "POST", body });
      const data = (await res.json().catch(() => null)) as
        | { ok?: boolean; scanId?: string; error?: string; message?: string }
        | null;
      if (!res.ok || !data?.ok || !data.scanId) {
        setBusy(false);
        setError(data?.message ?? data?.error ?? "The scan could not start — try again.");
        return;
      }
      // Accepted: the mind map takes it from here and streams this run live.
      router.push(`/scan/${data.scanId}`);
    } catch {
      setBusy(false);
      setError("Network error — the upload never landed. Try again.");
    }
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
          disabled={!file || busy}
          className="shrink-0 rounded-lg px-4 py-2 text-[13px] font-semibold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
          style={{ background: INK }}
        >
          {busy ? "Starting…" : "Start scan"}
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
