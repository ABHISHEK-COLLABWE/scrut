"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import HoverPrefetchLink from "./HoverPrefetchLink";
import Icon from "./Icon";

/* The Applications group in the rail. The server bakes every scan the
   visitor owns into the page; the group header is a toggle — collapsed
   shows the newest handful (the range the mock always showed), expanded
   lists all of them. The open/closed state is pure view state, which is
   why this small piece is a client island while the rail around it stays
   server-rendered. */

const SHOW_FIRST = 8;

/* Row status dots — the same semantics the risk rows use elsewhere: green
   finished, red failed, amber in flight. (Duplicated hexes rather than an
   import so this client island doesn't pull the server rail into its
   bundle.) */
const DOT = {
  done: "#5EA83C",
  failed: "#C81E1E",
  other: "#C9A227",
} as const;

const MUTED = "#8A8A83";
const DANGER = "#B3261E";
const DANGER_SOFT = "#FBE9E7";

export function ApplicationsList(props: {
  scans: Array<{ id: string; name: string; status: string; riskScore: number | null }>;
  /** The rail's row styling, passed in so rows match the rest of the nav. */
  rowClass: string;
  /** Off on the auth-free fixture preview; the API enforces ownership anyway. */
  canDelete?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  // Rows deleted this session. `router.refresh()` replaces `scans` with the
  // server's list; this set only bridges the instant until that lands.
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState<string | null>(null);
  const [working, setWorking] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const scans = useMemo(
    () => props.scans.filter((s) => !removed.has(s.id)),
    [props.scans, removed]
  );
  const visible = open ? scans : scans.slice(0, SHOW_FIRST);
  const hiddenCount = scans.length - SHOW_FIRST;

  function settle(id: string) {
    setRemoved((prev) => new Set(prev).add(id));
    setConfirming(null);
    router.refresh();
  }

  async function remove(id: string) {
    setWorking(id);
    setError(null);
    const res = await fetch(`/api/scans/${id}`, { method: "DELETE" }).catch(() => null);
    setWorking(null);
    if (res?.ok) return settle(id);
    if (res?.status === 404) {
      // Already gone — the row is stale, not undeletable.
      setError("That scan was already deleted.");
      return settle(id);
    }
    setConfirming(null);
    setError(
      res?.status === 401
        ? "Sign in again to delete."
        : res?.status === 409
          ? "That scan is still running. Delete it once it finishes."
          : res?.status === 429
            ? "Too many deletions. Try again later."
            : "Could not delete. Try again."
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title={open ? "Collapse applications" : "Expand applications"}
        className="mt-4 flex w-full cursor-pointer items-center gap-1 px-2.5 pb-1 text-[11px] font-medium text-[#8A8A83] transition-colors hover:text-[#4B4B47]"
      >
        Applications
        <Icon
          name="chevron-down"
          size={12}
          className={`ml-auto shrink-0 transition-transform duration-200 ${open ? "rotate-180" : ""}`}
        />
      </button>

      {scans.length === 0 && (
        <p className="px-2.5 pb-1 text-[11.5px] leading-relaxed text-[#8A8A83]">
          Nothing scanned yet — your projects will appear here.
        </p>
      )}

      {visible.map((s) => {
        if (confirming === s.id) {
          const busy = working === s.id;
          return (
            <div
              key={s.id}
              className="flex items-center gap-1.5 rounded-lg px-2.5 py-[5px] text-[11.5px]"
              style={{ background: DANGER_SOFT }}
            >
              <Icon name="trash" size={12} className="shrink-0" style={{ color: DANGER }} />
              {/* The row itself is the context — a name here truncates to
                  "checkout-s…" at this width and says less than the prompt. */}
              <span className="min-w-0 flex-1 truncate" style={{ color: DANGER }}>
                Delete this scan?
              </span>
              <button
                type="button"
                onClick={() => remove(s.id)}
                disabled={busy}
                aria-label={`Confirm deleting ${s.name}`}
                className="shrink-0 rounded px-1.5 py-[1px] text-[11px] font-semibold transition-colors hover:bg-white/70 disabled:opacity-50"
                style={{ color: DANGER }}
              >
                {busy ? "…" : "Delete"}
              </button>
              <button
                type="button"
                onClick={() => setConfirming(null)}
                disabled={busy}
                aria-label="Cancel delete"
                className="shrink-0 rounded px-1 text-[11px] text-[#8A8A83] transition-colors hover:bg-white/70"
              >
                ✕
              </button>
            </div>
          );
        }

        return (
          <div key={s.id} className="group relative">
            <HoverPrefetchLink href={`/scan/${s.id}`} className={props.rowClass}>
              <Icon name="folder" size={14} className="shrink-0 text-[#8A8A83]" />
              <span className="min-w-0 flex-1 truncate">{s.name}</span>
              {/* The dot yields to the trash button on hover: both want the same
                  right edge, and the status is already carried by the row's
                  presence in this list. */}
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full transition-opacity group-hover:opacity-0"
                aria-hidden="true"
                style={{
                  background:
                    s.status === "done" ? DOT.done : s.status === "failed" ? DOT.failed : DOT.other,
                }}
              />
            </HoverPrefetchLink>
            {/* Only finished scans offer this: a running one is a 409, so the
                control would be a button that cannot do its job. */}
            {props.canDelete && (s.status === "done" || s.status === "failed") && (
              <button
                type="button"
                onClick={() => {
                  setConfirming(s.id);
                  setError(null);
                }}
                aria-label={`Delete ${s.name}`}
                title="Delete this application"
                className="absolute right-1.5 top-1/2 grid h-5 w-5 -translate-y-1/2 place-items-center rounded text-[#8A8A83] opacity-0 transition-opacity group-hover:opacity-100 hover:bg-[#E2E2DD] hover:text-[#B3261E] focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#B3261E]"
              >
                <Icon name="trash" size={12} />
              </button>
            )}
          </div>
        );
      })}

      {error && (
        <p className="px-2.5 pb-1 text-[10.5px] leading-relaxed" style={{ color: DANGER }} role="alert">
          {error}
        </p>
      )}

      {!open && hiddenCount > 0 && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-[5px] text-[11.5px] text-[#8A8A83] transition-colors hover:bg-[#ECECE8] hover:text-[#4B4B47]"
        >
          Show {hiddenCount} more
        </button>
      )}
    </>
  );
}
