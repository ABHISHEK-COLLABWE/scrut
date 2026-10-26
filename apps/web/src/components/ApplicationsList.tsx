"use client";

import { useState } from "react";
import Link from "next/link";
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

export function ApplicationsList(props: {
  scans: Array<{ id: string; name: string; status: string; riskScore: number | null }>;
  /** The rail's row styling, passed in so rows match the rest of the nav. */
  rowClass: string;
}) {
  const [open, setOpen] = useState(false);
  const visible = open ? props.scans : props.scans.slice(0, SHOW_FIRST);
  const hiddenCount = props.scans.length - SHOW_FIRST;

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

      {props.scans.length === 0 && (
        <p className="px-2.5 pb-1 text-[11.5px] leading-relaxed text-[#8A8A83]">
          Nothing scanned yet — your projects will appear here.
        </p>
      )}

      {visible.map((s) => (
        <Link key={s.id} href={`/scan/${s.id}`} className={props.rowClass}>
          <Icon name="folder" size={14} className="shrink-0 text-[#8A8A83]" />
          <span className="min-w-0 flex-1 truncate">{s.name}</span>
          <span
            className="h-1.5 w-1.5 shrink-0 rounded-full"
            aria-hidden="true"
            style={{
              background:
                s.status === "done" ? DOT.done : s.status === "failed" ? DOT.failed : DOT.other,
            }}
          />
        </Link>
      ))}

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
