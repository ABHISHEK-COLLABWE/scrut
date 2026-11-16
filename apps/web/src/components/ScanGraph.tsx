"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Icon, { ATTACK_ICON, type IconName } from "./Icon";
import { SCAN_PHASES, phaseFromEvents } from "./scan-phases";
import { SEV_COLOR, SEV_LABEL } from "./chart-theme";
import {
  applyGraphMeta,
  candidateConfirmedBy,
  computeGraphLayout,
  EMPTY_GRAPH_STATE,
  GRAPH_H,
  GRAPH_ROOT_POINT,
  GRAPH_W,
  parseGraphMeta,
  scanGraphFromEvents,
  type GraphCandidateMeta,
  type GraphEventLike,
  type GraphFindingMeta,
  type GraphPresenceRecMeta,
} from "@/lib/scan-graph";

/**
 * The live scan, drawn as the discovery map it actually is.
 *
 * Geometry follows the reference mind-map: one hub on the left, curved
 * connectors fanning right, leaves riding nested elliptical rings — outer
 * ring of file dots, middle ring of scanner candidates, inner ring of
 * confirmed findings. Nodes appear as their pipeline event arrives: the hub
 * at root, the file ring flashing in with the repo map, candidates staggered
 * out of the deterministic pass (dashed — unverified by design), findings
 * landing as severity-coloured covers once the AI review consolidates them,
 * which flips their candidate siblings to confirmed styling.
 *
 * The canvas is therefore the same object the report is: click any finding
 * node for the detail popover; the analyst name and phase progress ride the
 * header strip instead of cluttering the fan.
 */

const FILE_DOT_R = 2.6;
const CAND_R = 8;
const FIND_R = 13;
const PRES_R = 11;

/** Presence category colour + label — the audit's own vocabulary, not severity's. */
const PRESENCE_COLOR: Record<"seo" | "aeo" | "brand", string> = {
  seo: "#0F766E",
  aeo: "#6D28D9",
  brand: "#BE185D",
};
const PRESENCE_LABEL: Record<"seo" | "aeo" | "brand", string> = {
  seo: "SEO",
  aeo: "AI answers",
  brand: "Brand",
};
const PRESENCE_GLYPH: Record<"seo" | "aeo" | "brand", IconName> = {
  seo: "search",
  aeo: "eye",
  brand: "shield",
};
const PRESENCE_IMPACT: Record<"high" | "medium" | "low", string> = {
  high: "var(--color-crit)",
  medium: "var(--color-med)",
  low: "var(--color-ok)",
};

/** Cap the number of file dots we actually draw: past this the fan is mud. */
const MAX_FILE_DOTS = 180;
/** Reveal budget for the staggered node animation, ms from first to last. */
const REVEAL_MS = 1600;

interface NodeSelection {
  kind: "candidate" | "finding" | "presence";
  title: string;
  severity: string;
  path: string | null;
  lines: string | null;
  whatIsWrong: string | null;
  whyItMatters: string | null;
  howToFix: string | null;
  attackType: string | null;
  cwe: string | null;
  tool?: string | null;
  models?: string[] | null;
  corroboration?: number | null;
  /* Presence-only fields. */
  category?: "seo" | "aeo" | "brand" | null;
  impact?: "high" | "medium" | "low" | null;
  evidence?: string | null;
  /** Screen position of the node's centre within the canvas box. */
  sx: number;
  sy: number;
}

export default function ScanGraph({
  events,
  status,
  done,
  failed,
  className,
  hideStepper = false,
}: {
  events: GraphEventLike[];
  status: string;
  done: boolean;
  failed: boolean;
  className?: string;
  /**
   * Embedded contexts where the host card already shows a phase stepper (the
   * live scan page's log board sits directly under this one) skip the graph's
   * own stepper instead of saying it twice.
   */
  hideStepper?: boolean;
}) {
  // Graph state folds the transcript once per render; up to a few hundred
  // events this is cheap and keeps the component logicless about ordering.
  const graph = useMemo(() => {
    let s = EMPTY_GRAPH_STATE;
    for (const e of events) {
      const meta = parseGraphMeta(e.meta);
      if (meta) s = applyGraphMeta(s, meta);
    }
    return s;
  }, [events]);

  const layout = useMemo(() => computeGraphLayout(graph), [graph]);

  // Staggered reveal: `revealed` counts how many leaves may draw. It pulses up
  // to the leaf count on the interval; a finished graph shows everything.
  const leafTotal = layout.leaves.length;
  const [revealed, setRevealed] = useState(0);
  const revealRef = useRef(0);
  useEffect(() => {
    if (done || failed) {
      setRevealed(leafTotal);
      revealRef.current = leafTotal;
      return;
    }
    const timer = setInterval(() => {
      revealRef.current = Math.min(leafTotal, revealRef.current + Math.max(1, Math.ceil(leafTotal / (REVEAL_MS / 30))));
      setRevealed(revealRef.current);
      if (revealRef.current >= leafTotal) clearInterval(timer);
    }, 30);
    return () => clearInterval(timer);
  }, [leafTotal, done, failed]);

  const [selected, setSelected] = useState<NodeSelection | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);

  /**
   * Auto-open: as the scan discovers things, the detail card follows the
   * discovery — the newest confirmed finding opens on arrival, a presence
   * recommendation likewise until the first finding takes the card. One card
   * per id (a ref, not state): manual closing must not re-trigger, and the
   * `graph` dependency re-running this on every event is exactly how the
   * next arrival gets its turn.
   */
  const autoOpened = useRef<string | null>(null);
  useEffect(() => {
    if (done || failed) return;
    const newestFinding = graph.findings[graph.findings.length - 1];
    if (newestFinding && autoOpened.current !== `f:${newestFinding.id}`) {
      autoOpened.current = `f:${newestFinding.id}`;
      focusNode(newestFinding.id, (sx, sy) => findingSelection(newestFinding, sx, sy));
      return;
    }
    const newestPresence = graph.presence[graph.presence.length - 1];
    if (newestPresence && autoOpened.current !== `p:${newestPresence.id}`) {
      autoOpened.current = `p:${newestPresence.id}`;
      focusNode(newestPresence.id, (sx, sy) => presenceSelection(newestPresence, sx, sy));
    }
  }, [graph, done, failed]);

  // Close the popover on Escape or on any click outside a node.
  useEffect(() => {
    if (!selected) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelected(null);
    };
    const onClick = (e: MouseEvent) => {
      if (canvasRef.current && e.target instanceof Element && canvasRef.current.contains(e.target)) return;
      setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("click", onClick);
    };
  }, [selected]);

  const dotFiles = graph.files.slice(0, MAX_FILE_DOTS);
  const truncatedDots = graph.files.length - dotFiles.length;
  // Dot → position lookup, built once per layout: a find() per dot across the
  // whole leaf list would be O(n²) on a 180-dot ring.
  const posOf = useMemo(() => {
    const m = new Map<string, { x: number; y: number }>();
    for (const l of layout.leaves) m.set(l.key, { x: l.x, y: l.y });
    return m;
  }, [layout]);

  const phase = phaseFromEvents(events);
  const label =
    failed ? "Scan failed" : done || status === "done" ? "Scan complete" : "Scanning";

  function findingSelection(f: GraphFindingMeta, sx: number, sy: number): NodeSelection {
    return {
      kind: "finding",
      title: f.title,
      severity: f.severity,
      path: f.path,
      lines: f.lines,
      whatIsWrong: f.whatIsWrong,
      whyItMatters: f.whyItMatters,
      howToFix: f.howToFix,
      attackType: f.attackType,
      cwe: f.cwe,
      tool: null,
      models: f.models,
      corroboration: f.corroboration,
      sx,
      sy,
    };
  }

  function presenceSelection(rec: GraphPresenceRecMeta, sx: number, sy: number): NodeSelection {
    return {
      kind: "presence",
      title: rec.title,
      severity: rec.impact,
      path: rec.targetPath ?? null,
      lines: null,
      whatIsWrong: rec.whatIsWrong,
      whyItMatters: rec.whyItMatters,
      howToFix: rec.howToFix,
      attackType: null,
      cwe: null,
      category: rec.category,
      impact: rec.impact,
      evidence: rec.evidence,
      sx,
      sy,
    };
  }

  function pickCandidate(c: GraphCandidateMeta, el: SVGCircleElement) {
    const rect = canvasRef.current?.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (!rect) return;
    const confirmed = candidateConfirmedBy(c, graph.findings);
    setSelected({
      kind: "candidate",
      title: confirmed ? confirmed.title : c.title,
      severity: confirmed ? confirmed.severity : c.severity,
      path: c.path,
      lines: confirmed?.lines ?? c.lines,
      whatIsWrong: confirmed?.whatIsWrong ?? null,
      whyItMatters: confirmed?.whyItMatters ?? null,
      howToFix: confirmed?.howToFix ?? null,
      attackType: confirmed?.attackType ?? null,
      cwe: confirmed?.cwe ?? null,
      tool: c.tool,
      models: confirmed?.models ?? null,
      corroboration: confirmed?.corroboration ?? null,
      sx: r.left - rect.left + r.width / 2,
      sy: r.top - rect.top + r.height / 2,
    });
  }

  function pickFinding(f: GraphFindingMeta, el: SVGCircleElement) {
    const rect = canvasRef.current?.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (!rect) return;
    setSelected(findingSelection(f, r.left - rect.left + r.width / 2, r.top - rect.top + r.height / 2));
  }

  function pickPresence(rec: GraphPresenceRecMeta, el: SVGCircleElement) {
    const rect = canvasRef.current?.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (!rect) return;
    setSelected(presenceSelection(rec, r.left - rect.left + r.width / 2, r.top - rect.top + r.height / 2));
  }

  /**
   * Open a node's detail card without a click, by finding the node the last
   * render put on the canvas and reading its screen position. Nodes reveal by
   * opacity only, so the element is queryable the same commit its event lands.
   */
  function focusNode(id: string, build: (sx: number, sy: number) => NodeSelection) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const node = canvas.querySelector(`[data-leaf-id="${CSS.escape(id)}"]`);
    const rect = canvas.getBoundingClientRect();
    if (!(node instanceof Element)) return;
    const r = node.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return;
    setSelected(build(r.left - rect.left + r.width / 2, r.top - rect.top + r.height / 2));
  }

  return (
    <div className={`relative flex h-full flex-col overflow-hidden ${className ?? ""}`}>
      <style>{scanGraphStyles}</style>

      {/* Status strip */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-3.5">
        <span className="flex items-center gap-2 text-[13.5px] font-semibold text-[#18181B]">
          {failed ? (
            <Icon name="alert" size={13} className="text-crit" aria-hidden="true" />
          ) : done || status === "done" ? (
            <Icon name="check" size={13} className="text-ok" aria-hidden="true" />
          ) : (
            <span
              className="cursor-blink inline-block h-1.5 w-1.5 rounded-full"
              style={{ background: "var(--color-crit)" }}
              aria-hidden="true"
            />
          )}
          {label}
        </span>
        <span className="truncate text-[12.5px] text-[#71717A]">
          {graph.root ? graph.root.name : "preparing…"}
        </span>
        <span className="ml-auto flex items-center gap-x-3 text-[12.5px] text-[#71717A]">
          <span aria-hidden="true">{graph.filesTotal || graph.files.length} files</span>
          <span>{graph.candidatesTotal || graph.candidates.length} candidate{graph.candidatesTotal === 1 ? "" : "s"}</span>
          {graph.presence.length > 0 && (
            <span>{graph.presence.length} presence gap{graph.presence.length === 1 ? "" : "s"}</span>
          )}
          <span className="font-semibold text-[#18181B]">
            {graph.findingsTotal || graph.findings.length} finding{graph.findingsTotal === 1 ? "" : "s"}
          </span>
        </span>
      </div>

      {/* Analyst tracker: who the AI review is and whether it is still walking. */}
      {graph.analyst && !done && !failed && (
        <div className="px-5 pb-2 text-[12px] text-[#71717A]">
          <span className="inline-flex items-center gap-2 rounded-full border border-[#E4E4E7] bg-[#F5F7FE] px-3 py-1">
            <span className="scan-analyst-pulse inline-block h-1.5 w-1.5 rounded-full" style={{ background: "var(--color-accent)" }} aria-hidden="true" />
            AI review · {graph.analyst.replace(/\s*\((deadline|unavailable)\)$/, "")}
          </span>
        </div>
      )}

      {/* Canvas */}
      <div ref={canvasRef} className="relative min-h-0 flex-1">
        <svg
          viewBox={`0 0 ${GRAPH_W} ${GRAPH_H}`}
          preserveAspectRatio="xMidYMid meet"
          className="h-full w-full"
          role="img"
          aria-label={
            `Scan graph: ${graph.filesTotal} files mapped, ` +
            `${graph.candidates.length} scanner candidates, ` +
            `${graph.presence.length} presence gaps, ` +
            `${graph.findings.length} findings confirmed`
          }
        >
          <defs>
            <radialGradient id="hub-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#2F6BFF" stopOpacity="0.28" />
              <stop offset="70%" stopColor="#2F6BFF" stopOpacity="0.1" />
              <stop offset="100%" stopColor="#2F6BFF" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* Hub pulses keep the canvas alive while the scan runs; they stop
              once it is over, matching the board's own quieting. */}
          {!done && !failed && (
            <>
              <circle className="hub-ring hub-ring-1" cx={GRAPH_ROOT_POINT.x} cy={GRAPH_ROOT_POINT.y} r={30} />
              <circle className="hub-ring hub-ring-2" cx={GRAPH_ROOT_POINT.x} cy={GRAPH_ROOT_POINT.y} r={30} />
            </>
          )}
          <circle
            cx={GRAPH_ROOT_POINT.x}
            cy={GRAPH_ROOT_POINT.y}
            r={52}
            fill="url(#hub-glow)"
            aria-hidden="true"
          />
          {/* Hub node: shield glyph inside a stroked disc, RepoRadar's mark and
              the scan's centre of gravity. */}
          <g
            className="graph-node"
            role="img"
            aria-label={`Scan root: ${graph.root?.name ?? "preparing"}`}
          >
            <circle
              cx={GRAPH_ROOT_POINT.x}
              cy={GRAPH_ROOT_POINT.y}
              r={26}
              className="graph-hub-disc"
            />
            <g
              transform={`translate(${GRAPH_ROOT_POINT.x - 11} ${GRAPH_ROOT_POINT.y - 11}) scale(0.92)`}
              stroke="var(--color-accent)"
              strokeWidth={1.9}
              fill="none"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 3l7 3v5.5c0 4.6-3 7.7-7 9.5-4-1.8-7-4.9-7-9.5V6z" />
              <path d="M9 12l2 2 4-4.2" />
            </g>
            <text
              x={GRAPH_ROOT_POINT.x}
              y={GRAPH_ROOT_POINT.y + 44}
              textAnchor="middle"
              className="graph-hub-label"
            >
              {graph.root?.name ?? "Starting…"}
            </text>
          </g>

          {/* Edge fan: drawn before the nodes so connectors sit under the
              covers. Staggered by index on the reveal counter. Files are
              deliberately silent: their dots draw without connectors, because
              a line is the graph's way of saying "this matters" — the scan
              earns its lines when an issue is found, not when a repo is
              merely mapped, and the opening seconds stay a quiet constellation
              rather than 200 spokes that fired before anything happened. */}
          <g aria-hidden="true">
            {layout.leaves.map((leaf, i) =>
              leaf.kind === "file" ? null : (
                <path
                  key={`e:${leaf.key}`}
                  d={layout.edgePaths[i]}
                  className="graph-edge"
                  data-shown={i < revealed || done || failed ? "1" : "0"}
                />
              )
            )}
          </g>

          {/* File ring: dot i is leaf i in the layout (files are laid out
              first), so the reveal counter drives both edges and dots with
              one index scale. */}
          <g aria-hidden="true">
            {dotFiles.map((f, i) => {
              const p = posOf.get(`f:${f.path}`);
              if (!p) return null;
              return (
                <circle
                  key={`f:${f.path}`}
                  className="graph-file-dot graph-node-fade"
                  data-shown={i < revealed || done || failed ? "1" : "0"}
                  cx={p.x}
                  cy={p.y}
                  r={FILE_DOT_R}
                >
                  <title>{f.path}</title>
                </circle>
              );
            })}
          </g>

          {/* Candidates and findings. The candidates' dashed styling is the
              "unverified" state the scanner reports: honest, until the AI
              review consolidates and flips it. */}
          {layout.leaves.map((leaf, i) => {
            if (leaf.kind === "file") return null;
            const shown = i < revealed + 200 || done || failed;
            if (leaf.kind === "presence") {
              // Presence recommendations: dashed, category-tinted nodes riding
              // their inner band — visibly the other arm of the audit, never
              // mistaken for a security finding's solid severity cover.
              const rec = leaf.presence!;
              const col = PRESENCE_COLOR[rec.category];
              const glyph = PRESENCE_GLYPH[rec.category];
              return (
                <g
                  key={leaf.key}
                  className="graph-node graph-node-fade"
                  data-shown={shown ? "1" : "0"}
                  data-leaf-id={rec.id}
                >
                  <circle
                    cx={leaf.x}
                    cy={leaf.y}
                    r={PRES_R}
                    className="graph-pres"
                    style={{ fill: col, stroke: col }}
                    onClick={(e) => pickPresence(rec, e.currentTarget)}
                  >
                    <title>{`${PRESENCE_LABEL[rec.category] ?? rec.category}: ${rec.title}`}</title>
                  </circle>
                  <g
                    transform={`translate(${leaf.x - 6.5} ${leaf.y - 6.5})`}
                    pointerEvents="none"
                    aria-hidden="true"
                  >
                    <Icon name={glyph} size={13} stroke={col} strokeWidth={2} />
                  </g>
                </g>
              );
            }
            if (leaf.kind === "candidate") {
              const c = leaf.candidate!;
              const confirmed = candidateConfirmedBy(c, graph.findings);
              const color = SEV_COLOR[(confirmed?.severity ?? c.severity).toLowerCase()] ?? SEV_COLOR.info;
              if (confirmed) return null; // drawn as its finding node below
              return (
                <g
                  key={leaf.key}
                  className="graph-node graph-node-fade"
                  data-shown={shown ? "1" : "0"}
                  data-leaf-id={c.id}
                >
                  <circle
                    cx={leaf.x}
                    cy={leaf.y}
                    r={CAND_R}
                    className="graph-cand"
                    onClick={(e) => pickCandidate(c, e.currentTarget)}
                  >
                    <title>{`${c.title} — ${c.path ?? c.tool}, awaiting confirmation`}</title>
                  </circle>
                </g>
              );
            }
            const f = leaf.finding!;
            const sev = (f.severity || "").toLowerCase();
            const color = SEV_COLOR[sev] ?? SEV_COLOR.info;
            return (
              <g
                key={leaf.key}
                className="graph-node graph-node-fade"
                data-shown={shown ? "1" : "0"}
                data-leaf-id={f.id}
              >
                <circle cx={leaf.x} cy={leaf.y} r={FIND_R + 6} fill={color} opacity={0.16} aria-hidden="true" />
                <circle
                  cx={leaf.x}
                  cy={leaf.y}
                  r={FIND_R}
                  fill={color}
                  className="graph-finding"
                  onClick={(e) => pickFinding(f, e.currentTarget)}
                >
                  <title>{`${SEV_LABEL[sev] ?? sev}: ${f.title}${f.path ? ` — ${f.path}` : ""}`}</title>
                </circle>
                {(() => {
                  const glyph = ATTACK_ICON[f.attackType ?? ""];
                  return glyph ? (
                    <g
                      transform={`translate(${leaf.x - 7.5} ${leaf.y - 7.5})`}
                      pointerEvents="none"
                      aria-hidden="true"
                    >
                      <Icon name={glyph} size={15} stroke="#fff" strokeWidth={2} />
                    </g>
                  ) : null;
                })()}
              </g>
            );
          })}
        </svg>

        {/* Truncation notes: the graph never lies about what it did not draw. */}
        {(truncatedDots > 0 || graph.filesTruncated || graph.findingsTruncated) && (
          <div className="pointer-events-none absolute bottom-2 left-4 text-[11px] text-[#A1A9B5]">
            {truncatedDots > 0 && <div>showing {MAX_FILE_DOTS} of {graph.files.length} file dots</div>}
            {graph.filesTruncated && <div>file list capped at {graph.filesTotal}</div>}
            {graph.findingsTruncated && <div>showing first {graph.findings.length} of {graph.findingsTotal} findings</div>}
          </div>
        )}

        {/* Detail popover */}
        {selected && (
          <div
            className="graph-popover"
            role="dialog"
            aria-label="Finding detail"
            style={{
              left: Math.min(Math.max(selected.sx, 20), (canvasRef.current?.clientWidth ?? 400) - 20),
              top: selected.sy,
              transform: selected.sy > (canvasRef.current?.clientHeight ?? 400) * 0.66 ? "translate(-50%, calc(-100% - 14px))" : "translate(-50%, 14px)",
            }}
          >
            {selected.kind === "presence" ? (
              <>
                <div className="flex items-center gap-2">
                  <span
                    className="rounded-full px-1.5 py-px text-[10px] font-bold uppercase tracking-wider text-white"
                    style={{ background: selected.category ? PRESENCE_COLOR[selected.category] : PRESENCE_COLOR.brand }}
                  >
                    {selected.category ? PRESENCE_LABEL[selected.category] : ""}
                  </span>
                  <span
                    className="rounded-full border px-1.5 py-px text-[10px] font-semibold"
                    style={{
                      color: selected.impact ? PRESENCE_IMPACT[selected.impact] : "var(--color-med)",
                      borderColor: "var(--color-line)",
                    }}
                  >
                    impact · {selected.impact}
                  </span>
                </div>
                <p className="mt-1.5 text-[13px] font-semibold leading-snug text-[#18181B]">{selected.title}</p>
                {selected.path && (
                  <p className="mt-0.5 truncate font-mono text-[11px] text-[#71717A]">{selected.path}</p>
                )}
                {selected.evidence && (
                  <p className="mt-1 text-[11px] italic leading-relaxed text-[#A1A9B5]">{selected.evidence}</p>
                )}
                {selected.whatIsWrong && (
                  <p className="mt-2 line-clamp-3 text-[12px] leading-relaxed text-[#52565E]">{selected.whatIsWrong}</p>
                )}
                {selected.whyItMatters && (
                  <p className="mt-1.5 line-clamp-3 text-[12px] leading-relaxed text-[#52565E]" title={selected.whyItMatters}>
                    <span style={{ color: "var(--color-crit)" }}>If untreated · </span>
                    {selected.whyItMatters}
                  </p>
                )}
                {selected.howToFix && (
                  <p className="mt-1.5 line-clamp-2 text-[12px] leading-relaxed text-[#52565E]" title={selected.howToFix}>
                    <span style={{ color: "var(--color-ok)" }}>Fix · </span>
                    {selected.howToFix}
                  </p>
                )}
              </>
            ) : (
              <>
            <div className="flex items-center gap-2">
              <span
                className="rounded-full px-1.5 py-px text-[10px] font-bold uppercase tracking-wider text-white"
                style={{ background: SEV_COLOR[(selected.severity || "info").toLowerCase()] ?? SEV_COLOR.info }}
              >
                {selected.severity || "info"}
              </span>
              {selected.tool && (
                <span className="rounded-full border border-[#E4E4E7] px-1.5 py-px text-[10px] text-[#71717A]">
                  {selected.tool}
                </span>
              )}
              {selected.kind === "candidate" && !selected.whatIsWrong && (
                <span className="text-[10.5px] text-[#71717A]">candidate — unverified</span>
              )}
            </div>
            <p className="mt-1.5 text-[13px] font-semibold leading-snug text-[#18181B]">{selected.title}</p>
            {selected.path && (
              <p className="mt-0.5 truncate font-mono text-[11px] text-[#71717A]">
                {selected.path}
                {selected.lines ? `:${selected.lines}` : ""}
              </p>
            )}
            {selected.whatIsWrong && (
              <p className="mt-2 line-clamp-3 text-[12px] leading-relaxed text-[#52565E]">{selected.whatIsWrong}</p>
            )}
            {selected.whyItMatters && (
              <p className="mt-1.5 line-clamp-2 text-[12px] leading-relaxed text-[#52565E]" title={selected.whyItMatters}>
                <span style={{ color: "var(--color-crit)" }}>Untreated · </span>
                {selected.whyItMatters}
              </p>
            )}
            {selected.howToFix && (
              <p className="mt-1.5 line-clamp-2 text-[12px] leading-relaxed text-[#52565E]" title={selected.howToFix}>
                <span style={{ color: "var(--color-ok)" }}>Fix · </span>
                {selected.howToFix}
              </p>
            )}
            {selected.models && selected.models.length > 0 && (
              <p className="mt-1.5 text-[10.5px] text-[#A1A9B5]">
                confirmed by {selected.models.join(", ")}
              </p>
            )}
              </>
            )}
          </div>
        )}
      </div>

      {/* Phase stepper — same vocabulary as the log board, same styling. */}
      <ol
        className="scan-stepper border-t border-white/10 px-5 py-3"
        aria-label="Scan phases"
        hidden={hideStepper}
      >
        {SCAN_PHASES.map((name, i) => {
          const state = done || failed || i < phase ? "done" : i === phase ? "active" : "todo";
          return (
            <li key={name} className="scan-step" data-state={state} aria-current={state === "active" && !done && !failed ? "step" : undefined}>
              <span className={`scan-dot${state === "active" && !done && !failed ? " scan-dot-live" : ""}`}>
                {(state === "done" || ((done || failed) && i <= phase)) && <Icon name="check" size={9} aria-hidden="true" />}
              </span>
              <span className="scan-step-label">{name}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const scanGraphStyles = `
/* Light palette — ink on paper, matching the product's one theme. */
.graph-edge {
  fill: none;
  stroke: var(--color-line);
  stroke-width: 1;
  opacity: 0;
  transition: opacity 420ms ease;
}
.graph-edge[data-shown="1"] { opacity: 0.8; }
.graph-file-dot {
  fill: #B4B8C0;
  opacity: 0;
  transition: opacity 300ms ease;
}
.graph-file-dot[data-shown="1"] { opacity: 0.95; }
.graph-node-fade { opacity: 0; transition: opacity 320ms ease; }
.graph-node-fade[data-shown="1"] { opacity: 1; }
.graph-hub-disc {
  fill: var(--color-raise);
  stroke: var(--color-accent);
  stroke-width: 1.5;
}
.graph-hub-label {
  fill: var(--color-fog);
  font-size: 12px;
  font-family: var(--font-mono);
  font-weight: 600;
  paint-order: stroke;
  stroke: var(--color-raise);
  stroke-width: 3px;
}
.graph-cand {
  fill: rgba(161, 98, 7, 0.07);
  stroke: var(--color-med);
  stroke-width: 1.4;
  stroke-dasharray: 3 3;
  cursor: pointer;
}
.graph-cand:hover { fill: rgba(161, 98, 7, 0.16); }
.graph-pres {
  fill-opacity: 0.12;
  stroke-width: 1.5;
  stroke-dasharray: 4 3;
  cursor: pointer;
  transition: fill-opacity 140ms ease;
}
.graph-pres:hover { fill-opacity: 0.24; }
.graph-finding {
  cursor: pointer;
  transition: transform 140ms ease, filter 140ms ease;
  transform-box: fill-box;
  transform-origin: center;
}
.graph-finding:hover { transform: scale(1.18); filter: brightness(1.1); }
.graph-popover {
  position: absolute;
  z-index: 30;
  width: 300px;
  border-radius: 10px;
  border: 1px solid var(--color-line);
  background: var(--color-raise);
  padding: 10px 12px;
  box-shadow: 0 12px 32px rgba(24, 24, 27, 0.14);
}
.hub-ring {
  fill: none;
  stroke: rgba(47, 107, 255, 0.4);
  stroke-width: 1;
  transform-box: fill-box;
  transform-origin: center;
}
.hub-ring-1 { animation: hub-pulse 2.4s ease-out infinite; }
.hub-ring-2 { animation: hub-pulse 2.4s ease-out 1.2s infinite; }
@keyframes hub-pulse {
  0% { transform: scale(1); opacity: 0.55; }
  80% { transform: scale(3.4); opacity: 0; }
  100% { transform: scale(3.4); opacity: 0; }
}
.scan-analyst-pulse { animation: analyst-blink 1.4s ease-in-out infinite; }
@keyframes analyst-blink {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.25; }
}
`;
