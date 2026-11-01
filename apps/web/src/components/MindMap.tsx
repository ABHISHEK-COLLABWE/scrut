"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Icon, { ATTACK_ICON, type IconName } from "./Icon";
import { SEV_LABEL, attackLabel } from "./chart-theme";
import { buildFixPrompt } from "@/lib/fix-prompt";
import { buildPresenceFixPrompt } from "@/lib/presence";
import {
  candidateConfirmedBy,
  scanGraphFromEvents,
  type GraphCandidateMeta,
  type GraphEventLike,
  type GraphFindingMeta,
  type GraphPresenceRecMeta,
} from "@/lib/scan-graph";

/**
 * The live scan, drawn as a NotebookLM-style mind map — the page's spark
 * moment.
 *
 * A dark instrument canvas: the project sits left, and every branch the
 * pipeline actually walks grows to its right — asset mapping, static
 * analysis, the AI red team, the web-presence audit, the verdict. Connectors
 * are horizontal-tangent bezier curves, so new branches grow rather than
 * snap. Confirmed vulnerabilities are severity-coloured pill leaves that land
 * the instant their event streams in; clicking one opens the dossier card,
 * which carries the full finding record and the one-click fix prompt.
 *
 * Data comes from the same transcript events the log reads (`graph-*` meta on
 * ScanEvent rows) — one payload, two consumers, no second transport. The tree
 * is rebuilt from the folded graph state on every render; the fold is
 * deterministic, so a replay draws the same map the live run drew.
 */

/* --- dark-canvas severity palette ---------------------------------------- */
/* The mind map lives on a paper ground: white canvas, graphite ink. The
   global dark-token ramp is invisible there, so one local ramp — tuned for
   text-on-white — drives severity dots, chips and label tints. The `.chip`
   classes and the global tokens stay untouched everywhere else. */
const SEV_DARK: Record<string, string> = {
  critical: "#E5484D",
  high: "#E8590C",
  medium: "#D97706",
  low: "#109862",
  info: "#64748B",
};

/* Presence categories ride the identity colours the report already uses. */
const PRESENCE_DARK: Record<string, string> = {
  seo: "#0D9488",
  aeo: "#7C3AED",
  brand: "#DB2777",
};
const PRESENCE_LABEL: Record<string, string> = {
  seo: "SEO",
  aeo: "AI answers",
  brand: "Brand",
};

/**
 * Family branch labels, shortened for the narrow column the map gives a
 * branch pill — the full label still lives in the dossier and the report.
 */
const FAMILY_SHORT: Record<string, string> = {
  "information-disclosure": "Info disclosure",
  "security-misconfiguration": "Misconfiguration",
  "credential-exposure": "Credential exposure",
};

const ACCENT = "#3D7DF2";

/* --- geometry -------------------------------------------------------------- */

/** x origin per depth, tuned so a fully-grown tree fits a ~670px canvas. */
const COL_X = [20, 216, 396, 592];
/** Canvas floor: the widest pill column (COL_X[3] + its 176px ceiling). */
const COL_MIN_W = 776;
const ROW_H = 56; // one leaf row: node + generous gap so every pill breathes
const BRANCH_GAP = 22; // breathing room between top-level subtrees
const PAD_TOP = 16;
const PAD_BOTTOM = 44;

const NODE_H = { root: 40, branch: 30, leaf: 26 } as const;

interface MMNode {
  id: string;
  parentId: string | null;
  depth: number;
  kind: "root" | "branch" | "leaf";
  label: string;
  /** Small detached text inside the pill, right-aligned (counts, line no). */
  meta?: string;
  icon?: IconName;
  /** Severity key → left dot. */
  sev?: string;
  /** Presence category → its own text tint. */
  tone?: string;
  /** Unverified candidate / skipped stub. */
  dashed?: boolean;
  /** Branch is enumerated but its work has not started — shimmer dot. */
  pending?: boolean;
  clickable?: boolean;
  /** The dossier backing payload; structural pills carry none. */
  finding?: GraphFindingMeta;
  candidate?: GraphCandidateMeta;
  presence?: GraphPresenceRecMeta;
}

interface Laid {
  node: MMNode;
  x: number;
  /** Top edge. */
  y: number;
  w: number;
  h: number;
}

interface TreeLayout {
  rows: Laid[];
  edges: Array<{ key: string; parent: Laid; child: Laid; dashed: boolean }>;
  contentH: number;
}

interface Dossier {
  id: string;
  kind: "finding" | "candidate" | "presence";
  title: string;
  severity: string;
  path: string | null;
  lines: string | null;
  whatIsWrong: string | null;
  whyItMatters: string | null;
  howToFix: string | null;
  attackType: string | null;
  cwe: string | null;
  exploitPath: string | null;
  models: string[] | null;
  corroboration: number | null;
  /** candidate-only */
  tool?: string | null;
  /** presence-only */
  category?: string | null;
  impact?: string | null;
  evidence?: string | null;
}

/* --- tree building ---------------------------------------------------------- */

function toolLabel(tool: string): string {
  switch (tool) {
    case "regex-secret":
    case "gitleaks":
      return "Secrets scan";
    case "eslint-security":
      return "ESLint SAST";
    case "npm-audit":
      return "Dependencies";
    case "malware-lens":
      return "Malware lens";
    case "semgrep":
      return "Semgrep";
    case "nuclei":
    case "nuclei-sandbox":
      return "Live attacks";
    default:
      return tool.replace(/-/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  }
}

function shortModels(models: string[] | null | undefined): string | null {
  if (models == null || models.length === 0) return null;
  const names = models.map((m) => {
    const v = m.includes("/") ? m.split("/")[1] ?? m : m;
    return v.replace(":free", "");
  });
  const head = names.slice(0, 3).join(", ");
  return names.length > 3 ? `${head} +${names.length - 3}` : head;
}

/**
 * Fold graph state into the mind map's node tree. All four branches exist
 * from the first frame as pending stubs, so the map opens with the silhouette
 * it keeps — structure first, discoveries fill in.
 */
function buildTree(
  graph: ReturnType<typeof scanGraphFromEvents>,
  projectName: string,
  done: boolean,
  failed: boolean,
  riskScore: number | null
): MMNode[] {
  const nodes: MMNode[] = [];
  const rootLabel = (graph.root?.name ?? (projectName || "Project")).slice(0, 34) || "Project";
  const remote = graph.root?.remote ?? false;

  nodes.push({
    id: "root",
    parentId: null,
    depth: 0,
    kind: "root",
    label: remote ? "Live target" : rootLabel,
    icon: remote ? "server" : "file",
  });

  /* --- Asset mapping ------------------------------------------------------- */
  nodes.push({
    id: "b-recon",
    parentId: "root",
    depth: 1,
    kind: "branch",
    label: "Asset mapping",
    icon: "search",
  });
  if (graph.files.length === 0) {
    nodes.push({
      id: "l-recon-wait",
      parentId: "b-recon",
      depth: 2,
      kind: "leaf",
      label: remote ? "probing live target…" : "indexing repository…",
      pending: !failed,
      dashed: remote,
    });
  } else if (remote) {
    nodes.push({
      id: "l-recon-live",
      parentId: "b-recon",
      depth: 2,
      kind: "leaf",
      label: "live host · attack loop probing",
      sev: "info",
      icon: "bolt",
    });
  } else {
    nodes.push({
      id: "l-recon-count",
      parentId: "b-recon",
      depth: 2,
      kind: "leaf",
      label: `${graph.filesTotal || graph.files.length} files indexed${graph.filesTruncated ? "+" : ""}`,
      icon: "folder",
    });
    // Top-level directories, loudest first — where the code actually lives.
    const groups = new Map<string, number>();
    for (const f of graph.files) {
      const head = f.path.includes("/") ? `${f.path.split("/")[0]}/` : "(root)";
      groups.set(head, (groups.get(head) ?? 0) + 1);
    }
    [...groups.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .forEach(([dir, n], i) => {
        nodes.push({
          id: `l-recon-dir-${i}`,
          parentId: "b-recon",
          depth: 2,
          kind: "leaf",
          label: dir,
          meta: String(n),
          icon: "folder",
        });
      });
  }

  /* --- Static analysis ------------------------------------------------------ */
  nodes.push({
    id: "b-scan",
    parentId: "root",
    depth: 1,
    kind: "branch",
    label: "Static analysis",
    icon: "code",
  });
  if (graph.candidates.length === 0) {
    nodes.push({
      id: "l-scan-wait",
      parentId: "b-scan",
      depth: 2,
      kind: "leaf",
      label: remote ? "no source to scan — live probing only" : "secrets · sast · advisories…",
      pending: !failed && !remote && !done,
      dashed: remote,
    });
  } else {
    // One sub-branch per scanner tool, its candidates beneath. A candidate the
    // AI review later confirmed is drawn by its finding under the red team —
    // the twin here would state the same fact twice.
    //
    // The `seen` set is not paranoia: scans recorded before candidate ids were
    // made collision-free can carry two rows sharing an id, and a repeated id
    // here becomes two React children with the same key.
    const byTool = new Map<string, GraphCandidateMeta[]>();
    const seenCandidates = new Set<string>();
    for (const c of graph.candidates) {
      if (seenCandidates.has(c.id)) continue;
      seenCandidates.add(c.id);
      const list = byTool.get(c.tool) ?? [];
      if (list.length < 5) list.push(c);
      byTool.set(c.tool, list);
    }
    let drawn = 0;
    byTool.forEach((candidates, tool) => {
      const toolNode: MMNode = {
        id: `b-tool-${tool}`,
        parentId: "b-scan",
        depth: 2,
        kind: "branch",
        label: toolLabel(tool),
        icon:
          tool.includes("secret") || tool.includes("gitleaks")
            ? "key"
            : tool === "npm-audit"
              ? "layers"
              : tool === "malware-lens"
                ? "alert"
                : "code",
      };
      nodes.push(toolNode);
      candidates.forEach((c) => {
        if (candidateConfirmedBy(c, graph.findings)) return;
        drawn++;
        nodes.push({
          id: `c:${c.id}`,
          parentId: toolNode.id,
          depth: 3,
          kind: "leaf",
          label: c.title,
          sev: c.severity,
          dashed: true,
          candidate: c,
          clickable: true,
        });
      });
    });
    const unconfirmed = graph.candidates.filter((c) => !candidateConfirmedBy(c, graph.findings)).length;
    if (drawn < unconfirmed) {
      nodes.push({
        id: "l-scan-more",
        parentId: "b-scan",
        depth: 2,
        kind: "leaf",
        label: `+${unconfirmed - drawn} more under review`,
        icon: "filter",
      });
    }
  }

  /* --- AI red team ----------------------------------------------------------- */
  nodes.push({
    id: "b-red",
    parentId: "root",
    depth: 1,
    kind: "branch",
    label: "AI red team",
    icon: "bolt",
  });
  const analystName = graph.analyst?.replace(/\s*\((deadline|unavailable)\)$/, "");
  if (analystName) {
    nodes.push({
      id: "l-red-analyst",
      parentId: "b-red",
      depth: 2,
      kind: "leaf",
      label: analystName,
      icon: "shield",
    });
  }
  if (graph.findings.length === 0) {
    nodes.push({
      id: "l-red-wait",
      parentId: "b-red",
      depth: 2,
      kind: "leaf",
      label: failed ? "review ended" : "walking the attack surface…",
      pending: !done && !failed,
    });
  } else {
    // Confirmed findings grouped by attack family, first appearance order.
    const fams = new Map<string, GraphFindingMeta[]>();
    for (const f of graph.findings) {
      const key = f.attackType ?? "other";
      const list = fams.get(key) ?? [];
      if (list.length < 10) list.push(f);
      fams.set(key, list);
    }
    fams.forEach((fs, at) => {
      nodes.push({
        id: `b-fam-${at}`,
        parentId: "b-red",
        depth: 2,
        kind: "branch",
        label: FAMILY_SHORT[at] ?? attackLabel(at),
        icon: ATTACK_ICON[at] ?? "target",
      });
      fs.forEach((f) => {
        nodes.push({
          id: `d:${f.id}`,
          parentId: `b-fam-${at}`,
          depth: 3,
          kind: "leaf",
          label: f.title,
          sev: f.severity,
          finding: f,
          clickable: true,
        });
      });
    });
  }

  /* --- Web presence ----------------------------------------------------------- */
  nodes.push({
    id: "b-pres",
    parentId: "root",
    depth: 1,
    kind: "branch",
    label: "Web presence",
    icon: "eye",
  });
  if (graph.presence.length === 0) {
    nodes.push({
      id: "l-pres-wait",
      parentId: "b-pres",
      depth: 2,
      kind: "leaf",
      label: remote ? "skipped — no source" : "seo · aeo · brand…",
      pending: !done && !failed && !remote,
      dashed: remote,
    });
  } else {
    const cats = new Map<string, GraphPresenceRecMeta[]>();
    for (const r of graph.presence) {
      const list = cats.get(r.category) ?? [];
      list.push(r);
      cats.set(r.category, list);
    }
    cats.forEach((rs, cat) => {
      nodes.push({
        id: `b-cat-${cat}`,
        parentId: "b-pres",
        depth: 2,
        kind: "branch",
        label: PRESENCE_LABEL[cat] ?? cat,
        icon: cat === "seo" ? "search" : cat === "aeo" ? "eye" : "shield",
      });
      rs.slice(0, 6).forEach((r) => {
        nodes.push({
          id: `p:${r.id}`,
          parentId: `b-cat-${cat}`,
          depth: 3,
          kind: "leaf",
          label: r.title,
          tone: PRESENCE_DARK[cat],
          presence: r,
          clickable: true,
        });
      });
    });
  }

  /* --- Verdict ----------------------------------------------------------------- */
  if (done || failed) {
    nodes.push({
      id: "b-verdict",
      parentId: "root",
      depth: 1,
      kind: "branch",
      label: "Verdict",
      icon: failed ? "alert" : "check",
    });
    if (failed) {
      nodes.push({
        id: "l-verdict-failed",
        parentId: "b-verdict",
        depth: 2,
        kind: "leaf",
        label: "scan failed — see transcript",
        sev: "critical",
        icon: "alert",
      });
    } else {
      nodes.push({
        id: "l-verdict-score",
        parentId: "b-verdict",
        depth: 2,
        kind: "leaf",
        label: `risk ${riskScore ?? 0}/100`,
        sev:
          riskScore != null && riskScore >= 70
            ? "critical"
            : riskScore != null && riskScore >= 40
              ? "high"
              : "medium",
        icon: "gauge",
      });
      nodes.push({
        id: "l-verdict-count",
        parentId: "b-verdict",
        depth: 2,
        kind: "leaf",
        label:
          graph.findings.length === 0
            ? "nothing exploitable surfaced"
            : `${graph.findings.length} confirmed finding${graph.findings.length === 1 ? "" : "s"}`,
        sev: graph.findings.length === 0 ? "low" : undefined,
        icon: graph.findings.length === 0 ? "shield-check" : "activity",
      });
      const corroborated = graph.findings.filter((f) => (f.corroboration ?? 0) >= 2).length;
      if (corroborated > 0) {
        nodes.push({
          id: "l-verdict-agree",
          parentId: "b-verdict",
          depth: 2,
          kind: "leaf",
          label: `${corroborated} confirmed by ≥2 reviewers`,
          icon: "list",
        });
      }
    }
  }

  // Last line of defence for React keys: the fold dedupes candidates and
  // findings, but any id source added later must not be able to put two
  // children with the same key into the lists below. First occurrence wins.
  const seenIds = new Set<string>();
  return nodes.filter((n) => {
    if (seenIds.has(n.id)) return false;
    seenIds.add(n.id);
    return true;
  });
}

/* --- layout ------------------------------------------------------------------ */

/**
 * Estimated pill width — the DOM label ellipses to exactly this width. Widths
 * are clamped per column so nothing spills into the next column's x origin
 * (COL_X above is derived from these maximums).
 */
function pillWidth(n: MMNode): number {
  const isRoot = n.kind === "root";
  const fontW = isRoot ? 7.1 : n.kind === "branch" ? 7.2 : 6.7; // branch labels are semibold
  const iconW = n.icon ? 26 : 0;
  const dotW = n.sev && n.kind === "leaf" ? 14 : 0;
  const metaW = n.meta ? n.meta.length * 5.6 + 8 : 0;
  const badgeW = n.finding != null && (n.finding.corroboration ?? 0) >= 2 ? 30 : 0;
  const textW = n.label.length * fontW;
  // Per-column ceilings keep every edge's start point left of its child's.
  const max = isRoot ? 164 : n.depth === 1 ? 150 : n.depth === 2 ? 160 : 176;
  const min = isRoot ? 132 : n.kind === "branch" ? 104 : 96;
  return Math.round(Math.min(max, Math.max(min, 18 + iconW + dotW + textW + metaW + badgeW)));
}

function measureTree(nodes: MMNode[]): TreeLayout {
  const children = new Map<string, string[]>();
  for (const n of nodes) {
    if (!n.parentId) continue;
    const list = children.get(n.parentId) ?? [];
    list.push(n.id);
    children.set(n.parentId, list);
  }
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const rows = new Map<string, Laid>();

  // Depth-3 leaves that would overflow the last column clamp there: the tree
  // stays four columns wide no matter how many findings land, and rows grow
  // downward instead.
  const depthOf = (n: MMNode): number => Math.min(n.depth, 3);

  let cursor = PAD_TOP;
  // Post-order walk: leaves claim rows; a branch centres on its first and
  // last child; after each top-level subtree the cursor breathes.
  const walk = (id: string): { top: number; bottom: number } => {
    const n = byId.get(id)!;
    const h = n.kind === "root" ? NODE_H.root : n.kind === "branch" ? NODE_H.branch : NODE_H.leaf;
    const kids = children.get(id) ?? [];
    let top: number;
    let bottom: number;
    if (kids.length === 0) {
      top = cursor;
      bottom = top + h;
      cursor = bottom + (ROW_H - h) * (n.parentId === "root" ? 0 : 1) + (n.parentId === "root" ? BRANCH_GAP : 0);
    } else {
      const spans = kids.map((k) => walk(k));
      const t = spans[0]!.top;
      const b = spans[spans.length - 1]!.bottom;
      top = (t + b - h) / 2;
      bottom = top + h;
    }
    rows.set(id, { node: n, x: COL_X[depthOf(n)]!, y: top, w: pillWidth(n), h });
    return { top, bottom };
  };
  const rootRow = walk("root");

  const edges: TreeLayout["edges"] = [];
  for (const n of nodes) {
    if (!n.parentId) continue;
    const parent = rows.get(n.parentId);
    const child = rows.get(n.id);
    if (!parent || !child) continue;
    edges.push({
      key: `${n.parentId}→${n.id}`,
      parent,
      child,
      dashed: Boolean(n.dashed) || Boolean(n.pending),
    });
  }

  const contentH = Math.max(cursor + PAD_BOTTOM, rootRow.bottom + PAD_BOTTOM);
  return { rows: [...rows.values()], edges, contentH };
}

/* --- component ------------------------------------------------------------------ */

export default function MindMap({
  events,
  status,
  done,
  failed,
  riskScore,
  className,
  transcript,
  scanId,
}: {
  events: GraphEventLike[];
  status: string;
  done: boolean;
  failed: boolean;
  riskScore?: number | null;
  className?: string;
  /**
   * The raw transcript section, handed over by the host. The map only owns
   * the open/close switch — the drawer slides over the canvas when opened,
   * so the transcript lives one button away without stealing the hero slot.
   */
  transcript?: React.ReactNode;
  /**
   * The scan's id, when the host has one — session flags (the completion
   * nudge) scope to it, so every finished scan earns its own notice.
   */
  scanId?: string;
}) {
  const graph = useMemo(() => scanGraphFromEvents(events), [events]);
  return (
    <MindMapBody
      graph={graph}
      status={status}
      done={done}
      failed={failed}
      riskScore={riskScore}
      className={className}
      transcript={transcript}
      scanId={scanId}
    />
  );
}

function MindMapBody({
  graph,
  status,
  done,
  failed,
  riskScore,
  className,
  transcript,
  scanId,
}: {
  graph: ReturnType<typeof scanGraphFromEvents>;
  status: string;
  done: boolean;
  failed: boolean;
  riskScore?: number | null;
  className?: string;
  transcript?: React.ReactNode;
  scanId?: string;
}) {
  const projectName = graph.root?.name ?? "";
  const tree = useMemo(
    () => buildTree(graph, projectName, done, failed, riskScore ?? null),
    [graph, projectName, done, failed, riskScore]
  );
  /* Canvas width arrives from a ResizeObserver on the map's own frame, so the
     composition can centre itself whatever the viewport does. */
  const chainRef = useRef<HTMLDivElement>(null);
  const [canvasW, setCanvasW] = useState(0);
  useEffect(() => {
    const el = chainRef.current;
    if (!el) return;
    setCanvasW(el.clientWidth);
    const ro = new ResizeObserver(() => setCanvasW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const layout = useMemo(() => {
    const laid = measureTree(tree);
    if (canvasW <= 0) return laid;
    // Center the whole composition in the canvas: the tree plus the lane its
    // story needs (44px gap + 320px boxes + rail clearance ≈ 420). Reserving
    // the lane even before a story exists means selections never reflow the
    // map — the tree sits one place, the story grows into its own lane.
    const minX = Math.min(...laid.rows.map((r) => r.x));
    const maxX = Math.max(...laid.rows.map((r) => r.x + r.w));
    const offset = Math.max(0, Math.round((canvasW - (maxX - minX + 420)) / 2) - minX);
    if (offset === 0) return laid;
    return {
      ...laid,
      rows: laid.rows.map((r) => ({ ...r, x: r.x + offset })),
      edges: laid.edges.map((e) => ({
        ...e,
        parent: { ...e.parent, x: e.parent.x + offset },
        child: { ...e.child, x: e.child.x + offset },
      })),
    };
  }, [tree, canvasW]);

  const scrollRef = useRef<HTMLDivElement>(null);
  // Auto-scroll state: default ON so the map lands on the newest discovery;
  // the reader scrolling up turns it off until they come back to the bottom.
  const nearBottom = useRef(true);
  const [selected, setSelected] = useState<Dossier | null>(null);
  const [logOpen, setLogOpen] = useState(false);

  const laidCount = layout.rows.length;
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !nearBottom.current) return;
    el.scrollTo({ top: el.scrollHeight, behavior: done || failed ? "smooth" : "auto" });
  }, [laidCount, done, failed]);

  /**
   * Auto-open the FIRST finding as it lands, so the reader learns what the
   * dossier holds without clicking. One open per scan: a card that keeps
   * telescoping over the map on every arrival hides the discovery it is
   * trying to present — subsequent findings announce themselves by popping
   * in, and clicking one opens the dossier by hand.
   */
  const autoOpened = useRef(false);
  useEffect(() => {
    if (done || failed || autoOpened.current) return;
    const newest = graph.findings[graph.findings.length - 1];
    if (!newest) return;
    autoOpened.current = true;
    setSelected(dossierOfFinding(newest));
  }, [graph, done, failed]);

  // Escape closes the topmost layer: the dossier, else the transcript drawer.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setSelected((cur) => {
        if (cur) {
          setDossierOpen(false);
          return null;
        }
        setLogOpen(false);
        return cur;
      });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const selectedPillId = selected
    ? `${selected.kind === "finding" ? "d" : selected.kind === "candidate" ? "c" : "p"}:${selected.id}`
    : null;

  function openNode(n: MMNode) {
    setDossierOpen(false);
    setChainCopied(false);
    // Opening any vulnerability proves the banner's lesson has landed.
    dismissNudge();
    if (n.finding) {
      setSelected(dossierOfFinding(n.finding));
    } else if (n.candidate) {
      // A candidate's dossier borrows its confirmed twin's detail when one
      // exists — the consolidation already made that match — otherwise it is
      // honest about being a scan-layer lead.
      const confirmed = candidateConfirmedBy(n.candidate, graph.findings);
      setSelected({
        id: n.candidate.id,
        kind: "candidate",
        title: confirmed ? confirmed.title : n.candidate.title,
        severity: confirmed ? confirmed.severity : n.candidate.severity,
        path: n.candidate.path,
        lines: confirmed?.lines ?? n.candidate.lines,
        whatIsWrong: confirmed?.whatIsWrong ?? null,
        whyItMatters: confirmed?.whyItMatters ?? null,
        howToFix: confirmed?.howToFix ?? null,
        attackType: confirmed?.attackType ?? null,
        cwe: confirmed?.cwe ?? null,
        exploitPath: confirmed?.exploitPath ?? null,
        models: confirmed?.models ?? null,
        corroboration: confirmed?.corroboration ?? null,
        tool: n.candidate.tool,
      });
    } else if (n.presence) {
      setSelected({
        id: n.presence.id,
        kind: "presence",
        title: n.presence.title,
        severity: n.presence.impact,
        path: n.presence.targetPath ?? null,
        lines: null,
        whatIsWrong: n.presence.whatIsWrong,
        whyItMatters: n.presence.whyItMatters,
        howToFix: n.presence.howToFix,
        attackType: null,
        cwe: null,
        exploitPath: null,
        models: null,
        corroboration: null,
        category: n.presence.category,
        impact: n.presence.impact,
        evidence: n.presence.evidence,
      });
    } else {
      setSelected(null); // structural pill — nothing to open
    }
  }

  const { rows, edges, contentH } = layout;

  /* The banner's teaching target: the map's first vulnerability, top-most. */
  const firstVulnRow = useMemo(() => {
    const vulns = layout.rows.filter((r) =>
      Boolean(r.node.finding ?? r.node.candidate ?? r.node.presence),
    );
    if (vulns.length === 0) return null;
    return [...vulns].sort((a, b) => a.y - b.y)[0] ?? null;
  }, [layout]);

  /* --- the selection story -------------------------------------------------------
     Clicking a vulnerability grows its review onto the canvas as connected
     boxes instead of a floating card: a green rail hangs the REVIEW box off
     the pill (what the problem is, why it happens), carries it down to the
     FIX box (the fix text plus the copyable prompt), and closes dashed on a
     "re-scan to confirm" chip. The story occupies the dossier's right band —
     the dossier stays behind the review box's "Full dossier" affordance, so
     the connected view and the detail card never fight for the same slot. */
  const [chainCopied, setChainCopied] = useState(false);
  const [dossierOpen, setDossierOpen] = useState(false);

  /* The payoff moment: a finished scan means the map is fully clickable, and
     the banner tells the reader exactly what clicking buys them — its cause
     and its fix hang off the line. Shows once per browser session. */
  const [nudge, setNudge] = useState(false);
  /* Every completed scan teaches the interaction once: the flag rides the
     scan's id, so the next run's completion earns its own notice. */
  const nudgeFlag = scanId ? `mm-nudge-seen:${scanId}` : "mm-nudge-seen";
  const dismissNudge = () => {
    setNudge(false);
    try {
      sessionStorage.setItem(nudgeFlag, "1");
    } catch {
      /* private mode etc — dismissal just doesn't persist */
    }
  };
  useEffect(() => {
    if (!done || failed) return;
    let seen = false;
    try {
      seen = sessionStorage.getItem(nudgeFlag) === "1";
    } catch {
      seen = false;
    }
    if (!seen) setNudge(true);
  }, [done, failed, nudgeFlag]);

  const story = useMemo(() => {
    if (!selected || canvasW <= 0) return null;
    const anchor = layout.rows.find((r) => r.node.id === selectedPillId);
    if (!anchor) return null;

    // The story hugs the pill: the review box sits one tree-gap to the pill's
    // right — exactly where a leaf of this node would land — so the connector
    // reads like the tree's own short branch, only green. Narrow canvases
    // simply scroll horizontally to reveal it.
    const w = 320;
    const x = anchor.x + anchor.w + 44;

    // An unverified candidate has no confirmed record to narrate; the story is
    // then honest about being a lead — review without a fix, verify only.
    const underReview = !selected.whatIsWrong && !selected.howToFix;
    const cap = (s: string | null, n: number): string | null =>
      s ? (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s) : null;

    const locBits: string[] = [];
    if (selected.path) locBits.push(`${selected.path}${selected.lines ? `:${selected.lines}` : ""}`);
    if (selected.cwe) locBits.push(selected.cwe);
    if (selected.tool) locBits.push(toolLabel(selected.tool));

    return {
      x,
      y: Math.max(8, anchor.y + anchor.h / 2 - 18),
      w,
      underReview,
      anchorX: anchor.x + anchor.w,
      anchorY: anchor.y + anchor.h / 2,
      title: selected.title,
      loc: locBits.join("  ·  ") || null,
      what: underReview ? null : cap(selected.whatIsWrong, 300),
      why: underReview ? null : cap(selected.whyItMatters, 200),
      fix: underReview ? null : cap(selected.howToFix, 320),
    };
  }, [selected, selectedPillId, layout, canvasW]);

  /* The boxes stack in normal flow inside the wrapper, so their heights are
     whatever the browser makes them — the rail is drawn from measured rects,
     not estimated ones. Re-measured whenever the story (or its width) moves. */
  const storyRef = useRef<HTMLDivElement>(null);
  const [storyGeom, setStoryGeom] = useState<{
    h: number;
    review: { y: number; h: number };
    fix: { y: number; h: number } | null;
    verify: { y: number; h: number } | null;
    /** bottom of the visible scroll window, in canvas coordinates, captured
        when the story appeared — decides whether the stack must grow upward. */
    visBottom: number;
  } | null>(null);
  useLayoutEffect(() => {
    const el = storyRef.current;
    if (!el || !story) {
      setStoryGeom(null);
      return;
    }
    const read = () => {
      const wrap = el.getBoundingClientRect();
      const box = (sel: string) => {
        const c = el.querySelector(sel);
        if (!(c instanceof HTMLElement)) return null;
        const r = c.getBoundingClientRect();
        return { y: r.top - wrap.top, h: r.height };
      };
      const sc = scrollRef.current;
      setStoryGeom({
        h: el.clientHeight,
        review: box(".mm-story-rev") ?? { y: 0, h: 0 },
        fix: box(".mm-story-fix"),
        verify: box(".mm-story-verify"),
        visBottom: sc ? sc.scrollTop + sc.clientHeight : Number.POSITIVE_INFINITY,
      });
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [story]);

  /* The stack must stay inside the window the user is looking at. A pill near
     the map's bottom rows has no room below for a ~420px story, so the story
     slides up and grows upward from the pill — that was the reported bug: the
     review used to keep pushing downward off-screen. The clamp is continuous,
     not a hard flip: it lifts the stack just as much as the space requires. */
  let storyY = story ? story.y : 0;
  if (story && storyGeom) {
    const limit = Math.min(Math.max(contentH, 320) - 24, storyGeom.visBottom - 12);
    if (story.y + storyGeom.h > limit) {
      storyY = Math.max(8, limit - storyGeom.h);
    }
  }

  const canvasH = Math.max(contentH, 320, story && storyGeom ? storyY + storyGeom.h + 24 : 0);

  const storyEdges: Array<{ d: string; dashed: boolean }> = [];
  if (story && storyGeom) {
    const railX = Math.max(4, story.x - 18);
    const stubX = Math.max(railX + 6, story.x - 5);
    const midAt = (b: { y: number; h: number }) => storyY + b.y + b.h / 2;
    const reviewMid = midAt(storyGeom.review);
    const fixMid = storyGeom.fix ? midAt(storyGeom.fix) : null;
    const verifyMid = storyGeom.verify ? midAt(storyGeom.verify) : null;

    // One path per line, and every line ends in an arrowhead pointing at the
    // box it feeds. The review line is the tree's own branch curve out of the
    // pill (horizontal tangents, mid at 0.5), flowing into the rail; the fix
    // and re-scan lines hang off that rail below it.
    const mx = story.anchorX + (railX - story.anchorX) * 0.5;
    storyEdges.push({
      d: `M ${story.anchorX} ${story.anchorY} C ${mx} ${story.anchorY}, ${mx} ${reviewMid}, ${railX} ${reviewMid} H ${stubX}`,
      dashed: false,
    });
    if (fixMid !== null) {
      storyEdges.push({ d: `M ${railX} ${reviewMid} V ${fixMid} H ${stubX}`, dashed: false });
      if (verifyMid !== null) {
        storyEdges.push({ d: `M ${railX} ${fixMid} V ${verifyMid} H ${stubX}`, dashed: true });
      }
    } else if (verifyMid !== null) {
      storyEdges.push({ d: `M ${railX} ${reviewMid} V ${verifyMid} H ${stubX}`, dashed: true });
    }
  }

  function copyChainPrompt() {
    if (!selected?.howToFix) return;
    navigator.clipboard
      .writeText(fixPromptFor(selected))
      .then(() => {
        setChainCopied(true);
        window.setTimeout(() => setChainCopied(false), 1600);
      })
      .catch(() => setChainCopied(false));
  }

  return (
    <div className={`mm relative flex h-full min-h-0 flex-col overflow-hidden ${className ?? ""}`}>
      <style>{mmStyles}</style>

      {/* — scrollable map body — */}
      <div
        ref={scrollRef}
        className="mm-scroll relative min-h-0 flex-1 overflow-auto"
        onScroll={(e) => {
          const el = e.currentTarget;
          nearBottom.current = el.scrollHeight - el.clientHeight - el.scrollTop < 64;
        }}
        onClick={(e) => {
          // Clicking map whitespace — not a pill, not the dossier — clears the
          // selection, the same affordance the reference graph uses.
          const t = e.target as Element;
          if (t.closest("[data-mm-pill], [data-mm-dossier], [data-mm-story]")) return;
          setSelected(null);
        }}
      >
        <div ref={chainRef} className="relative min-h-full" style={{ height: canvasH, minWidth: COL_MIN_W }}>
          <svg
            className="mm-svg absolute left-0 top-0"
            width={Math.max(canvasW, COL_MIN_W)}
            height={canvasH}
            viewBox={`0 0 ${Math.max(canvasW, COL_MIN_W)} ${canvasH}`}
            aria-hidden="true"
          >
            <defs>
              {/* Every line on the map ends in an arrowhead pointing at the
                  thing it feeds — graphite for the tree, accent for the
                  selected branch, green for a selection's story. */}
              <marker id="mm-ink-arrow" markerUnits="userSpaceOnUse" markerWidth={9} markerHeight={9} refX={7.5} refY={4.5} orient="auto">
                <path d="M0 0 L9 4.5 L0 9 Z" fill="rgba(23, 24, 28, 0.34)" />
              </marker>
              <marker id="mm-accent-arrow" markerUnits="userSpaceOnUse" markerWidth={9} markerHeight={9} refX={7.5} refY={4.5} orient="auto">
                <path d="M0 0 L9 4.5 L0 9 Z" fill={ACCENT} />
              </marker>
              <marker id="mm-green-arrow" markerUnits="userSpaceOnUse" markerWidth={9} markerHeight={9} refX={7.5} refY={4.5} orient="auto">
                <path d="M0 0 L9 4.5 L0 9 Z" fill="#109862" />
              </marker>
              <marker id="mm-red-arrow" markerUnits="userSpaceOnUse" markerWidth={9} markerHeight={9} refX={7.5} refY={4.5} orient="auto">
                <path d="M0 0 L9 4.5 L0 9 Z" fill="#E5484D" />
              </marker>
            </defs>
            {edges.map((e) => {
              const x1 = e.parent.x + e.parent.w;
              const y1 = e.parent.y + e.parent.h / 2;
              const x2 = e.child.x - 5;
              const y2 = e.child.y + e.child.h / 2;
              const mx = x1 + (x2 - x1) * 0.5;
              const d = `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`;
              const isSel = selectedPillId != null && e.child.node.id === selectedPillId;
              // Lines feeding a vulnerability carry its warning color — red,
              // with a red arrowhead — while audit/meta branches stay ink.
              const vuln = Boolean(
                e.child.node.finding ?? e.child.node.candidate ?? e.child.node.presence,
              );
              // pathLength=1 normalises the curve so the draw-in animation can
              // sweep it in exactly one dash — but a dashed (pending) edge
              // must keep raw units, or its dash pattern covers the whole path.
              return (
                <path
                  key={e.key}
                  d={d}
                  markerEnd={
                    isSel ? "url(#mm-accent-arrow)" : vuln ? "url(#mm-red-arrow)" : "url(#mm-ink-arrow)"
                  }
                  className={`mm-edge${e.dashed ? " mm-edge-dashed" : ""}${isSel ? " mm-edge-sel" : ""}${vuln && !isSel ? " mm-edge-vuln" : ""}`}
                  pathLength={e.dashed ? undefined : 1}
                />
              );
            })}
          </svg>

          {/* Selection story: the vulnerability's review hangs off the pill on
              a dedicated green rail, the fix follows on its own line with the
              copyable prompt, and a dashed chip closes on "re-scan". Hidden
              while the full dossier takes the band instead. */}
          {story && !dossierOpen && (
            <>
              {storyEdges.length > 0 && (
                <svg
                  className="mm-svg mm-story-svg absolute left-0 top-0"
                  width={Math.max(canvasW, COL_MIN_W)}
                  height={canvasH}
                  aria-hidden="true"
                >
                  {storyEdges.map((e, i) => (
                    <path
                      key={`st-${i}`}
                      d={e.d}
                      markerEnd="url(#mm-green-arrow)"
                      className={`mm-story-edge${e.dashed ? " mm-story-edge-dashed" : ""}`}
                    />
                  ))}
                </svg>
              )}
              <div
                ref={storyRef}
                data-mm-story="1"
                role="group"
                aria-label={`${story.underReview ? "Review status" : "Review and fix"}: ${story.title}`}
                className="mm-story-wrap"
                style={{ left: story.x, top: storyY, width: story.w }}
              >
                <article className="mm-story mm-story-rev">
                  <header className="mm-story-head">
                    <span className="mm-story-kicker">
                      {story.underReview ? "under review" : "review"}
                    </span>
                    {story.loc && <span className="mm-story-loc">{story.loc}</span>}
                  </header>
                  <h4 className="mm-story-title">{story.title}</h4>
                  {story.underReview ? (
                    <p className="mm-story-note">
                      The deterministic pass flagged this lead; the AI review has not
                      confirmed it yet, so there is no fix to apply. A re-scan with the
                      AI layer corroborates or clears it.
                    </p>
                  ) : (
                    <>
                      {story.what && (
                        <p className="mm-story-p">
                          <span className="mm-kicker-red">what</span>
                          {story.what}
                        </p>
                      )}
                      {story.why && (
                        <p className="mm-story-p">
                          <span className="mm-kicker-amber">why</span>
                          {story.why}
                        </p>
                      )}
                    </>
                  )}
                  {!story.underReview && (
                    <button
                      type="button"
                      className="mm-story-more"
                      onClick={() => setDossierOpen(true)}
                    >
                      Full dossier
                      <Icon name="arrow-up-right" size={11} aria-hidden="true" />
                    </button>
                  )}
                </article>

                {story.fix && (
                  <article className="mm-story mm-story-fix">
                    <header className="mm-story-head">
                      <span className="mm-story-kicker mm-story-kicker-green">fix</span>
                    </header>
                    <p className="mm-story-p">
                      <span className="mm-kicker-green">how</span>
                      {story.fix}
                    </p>
                    <button
                      type="button"
                      className={`mm-cta mm-story-cta${chainCopied ? " mm-story-cta-done" : ""}`}
                      onClick={copyChainPrompt}
                    >
                      <Icon name={chainCopied ? "check" : "copy"} size={13} aria-hidden="true" />
                      {chainCopied ? "fix prompt copied" : "Copy fix prompt"}
                    </button>
                  </article>
                )}

                <a
                  className="mm-story-verify"
                  href="/dashboard"
                  aria-label="Re-scan to confirm — drop the project again from the dashboard"
                >
                  <Icon name="shield-check" size={12} aria-hidden="true" />
                  re-scan to confirm
                </a>
              </div>
            </>
          )}

          {/* The coach: a continuously bobbing red arrow aiming at the map's
              first vulnerability — where to click and what it buys. It leaves
              the moment any vulnerability is opened. */}
          {nudge && !selected && firstVulnRow && (
            <div
              className="mm-coach"
              aria-hidden="true"
              style={{ left: firstVulnRow.x + firstVulnRow.w + 14, top: firstVulnRow.y + 2 }}
            >
              <svg className="mm-coach-arrow" width="18" height="16" viewBox="0 0 18 16">
                <path
                  d="M15.5 8H3.5"
                  fill="none"
                  stroke="#E5484D"
                  strokeWidth={2}
                  strokeLinecap="round"
                  markerEnd="url(#mm-red-arrow)"
                />
              </svg>
              <span className="mm-coach-label">click it — its cause &amp; fix</span>
            </div>
          )}

          {/* Pills */}
          {rows.map((r) => {
            const n = r.node;
            const isSel = selectedPillId != null && n.id === selectedPillId;
            const sevColor = n.sev ? SEV_DARK[n.sev] ?? SEV_DARK.info : null;
            const corroboration = n.finding?.corroboration ?? 0;
            return (
              <div
                key={n.id}
                data-mm-pill={n.clickable ? "1" : undefined}
                className={`mm-pill mm-${n.kind}${n.dashed ? " mm-pill-dashed" : ""}${
                  n.pending ? " mm-pill-pending" : ""
                }${isSel ? " mm-pill-sel" : ""}${n.clickable ? " mm-pill-click" : ""}`}
                style={{ left: r.x, top: r.y, width: r.w, height: r.h }}
                role={n.clickable ? "button" : undefined}
                tabIndex={n.clickable ? 0 : undefined}
                aria-label={
                  n.clickable
                    ? `${SEV_LABEL[n.sev ?? "info"] ?? "detail"}: ${n.label} — open detail`
                    : undefined
                }
                onClick={n.clickable ? () => openNode(n) : undefined}
                onKeyDown={
                  n.clickable
                    ? (e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          openNode(n);
                        }
                      }
                    : undefined
                }
              >
                {n.icon && (
                  <span className="mm-pill-icon">
                    <Icon name={n.icon} size={n.kind === "root" ? 13 : 11} />
                  </span>
                )}
                {sevColor && <span className="mm-dot" style={{ background: sevColor }} aria-hidden="true" />}
                <span className="mm-pill-label" style={{ color: n.tone ?? undefined }}>
                  {n.label}
                </span>
                {corroboration >= 2 && (
                  <span className="mm-badge" style={{ color: sevColor ?? ACCENT }}>
                    ×{corroboration}
                  </span>
                )}
                {n.meta && <span className="mm-pill-meta">{n.meta}</span>}
                {n.pending && <span className="mm-shimmer-dot" aria-hidden="true" />}
              </div>
            );
          })}
        </div>
      </div>

      {/* — completion nudge: tells the reader what clicking a vulnerability
          buys them; leaves when they click one or dismiss it — */}
      {nudge && (
        <aside className="mm-nudge" role="status" aria-live="polite">
          <span className="mm-summary-dot" aria-hidden="true" />
          <div className="mm-nudge-copy">
            <strong>Scan complete</strong>
            <p>
              Click any vulnerability to see its cause and fix — the review hangs right
              off its line.
            </p>
          </div>
          <button type="button" className="mm-nudge-x" onClick={dismissNudge} aria-label="Dismiss">
            <svg
              width="12"
              height="12"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </aside>
      )}

      {/* — footer strip — */}
      <div className="absolute bottom-3 left-4 right-4 z-20 flex items-end justify-between gap-3">
        {transcript ? (
          <button type="button" className="mm-ghost-btn" onClick={() => setLogOpen((v) => !v)} aria-expanded={logOpen}>
            <Icon name={logOpen ? "chevron-down" : "arrow-up-right"} size={13} aria-hidden="true" />
            {logOpen ? "Hide transcript" : "View transcript"}
          </button>
        ) : (
          <span />
        )}
        {!done && !failed && (
          <span className="mm-scanline" aria-hidden="true">
            <span />
          </span>
        )}
      </div>

      {/* — dossier: the deep-detail card, opened from the review box — */}
      {selected && dossierOpen && (
        <DossierCard dossier={selected} onClose={() => setDossierOpen(false)} />
      )}

      {/* — transcript drawer, over the canvas — */}
      <TranscriptDrawer open={logOpen} onClose={() => setLogOpen(false)}>
        {transcript}
      </TranscriptDrawer>
    </div>
  );
}

/**
 * The clipboard payload behind the "Copy fix prompt" affordance, shared by
 * the dossier card and the fix chain on the canvas.
 */
function fixPromptFor(dossier: Dossier): string {
  if (dossier.kind === "presence") {
    return buildPresenceFixPrompt({
      id: dossier.id,
      category: (dossier.category ?? "seo") as "seo" | "aeo" | "brand",
      impact: (dossier.impact ?? "medium") as "high" | "medium" | "low",
      title: dossier.title,
      whatIsWrong: dossier.whatIsWrong ?? "",
      whyItMatters: dossier.whyItMatters ?? "",
      howToFix: dossier.howToFix ?? "",
      evidence: dossier.evidence ?? "",
      targetPath: dossier.path ?? undefined,
    });
  }
  return buildFixPrompt({
    severity: dossier.severity,
    title: dossier.title,
    whatIsWrong: dossier.whatIsWrong ?? "",
    whyItMatters: dossier.whyItMatters ?? "",
    howToFix: dossier.howToFix ?? "",
    attackType: dossier.attackType ?? "other",
    cwe: dossier.cwe,
    path: dossier.path,
    lines: dossier.lines,
    exploitPath: dossier.exploitPath,
  });
}

function dossierOfFinding(f: GraphFindingMeta): Dossier {
  return {
    id: f.id,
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
    exploitPath: f.exploitPath ?? null,
    models: f.models,
    corroboration: f.corroboration,
  };
}

/* --- dossier ---------------------------------------------------------------- */

function DossierCard({ dossier, onClose }: { dossier: Dossier; onClose: () => void }) {
  const [copied, setCopied] = useState(false);
  const sev = dossier.severity ?? "info";
  const color =
    dossier.kind === "presence"
      ? PRESENCE_DARK[dossier.category ?? "brand"] ?? "#94A3B8"
      : SEV_DARK[sev] ?? SEV_DARK.info;

  async function copyPrompt() {
    try {
      await navigator.clipboard.writeText(fixPromptFor(dossier));
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      setCopied(false);
    }
  }

  const fixable =
    dossier.kind === "presence" ||
    (dossier.kind === "finding" && Boolean(dossier.whatIsWrong) && Boolean(dossier.howToFix));
  const agreement = shortModels(dossier.models);

  return (
    <div
      className="mm-dossier"
      data-mm-dossier="1"
      role="dialog"
      aria-label={dossier.kind === "presence" ? "Presence recommendation detail" : "Finding detail"}
    >
      <header className="flex items-start gap-2">
        {dossier.kind === "presence" && dossier.category ? (
          <span className="mm-chip" style={{ color, borderColor: color }}>
            {PRESENCE_LABEL[dossier.category] ?? dossier.category}
          </span>
        ) : (
          <span className="mm-chip" style={{ color, borderColor: color }}>
            {SEV_LABEL[sev] ?? sev}
          </span>
        )}
        {dossier.kind === "candidate" ? (
          <span className="mm-chip mm-chip-dim">unverified</span>
        ) : dossier.corroboration && dossier.corroboration >= 2 ? (
          <span
            className="mm-chip mm-chip-dim"
            title={dossier.models?.join(", ")}
          >
            ×{dossier.corroboration} agreement
          </span>
        ) : dossier.corroboration === 1 ? (
          <span className="mm-chip mm-chip-dim">one reviewer</span>
        ) : null}
        <button type="button" className="mm-close ml-auto" onClick={onClose} aria-label="Close detail">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </header>

      <h3 className="mm-dossier-title">{dossier.title}</h3>
      {(dossier.path || dossier.cwe || dossier.tool) && (
        <p className="mm-dossier-loc">
          {dossier.path}
          {dossier.lines ? `:${dossier.lines}` : ""}
          {dossier.cwe ? `  ·  ${dossier.cwe}` : ""}
          {dossier.tool ? `  ·  ${toolLabel(dossier.tool)}` : ""}
        </p>
      )}

      <div className="mm-dossier-space">
        {dossier.whatIsWrong && (
          <p>
            <span className="mm-kicker-red">what</span>
            {dossier.whatIsWrong}
          </p>
        )}
        {dossier.whyItMatters && (
          <p>
            <span className="mm-kicker-amber">impact</span>
            {dossier.whyItMatters}
          </p>
        )}
        {dossier.howToFix && (
          <p>
            <span className="mm-kicker-green">fix</span>
            {dossier.howToFix}
          </p>
        )}
        {dossier.exploitPath && <p className="mm-exploit">→ {dossier.exploitPath}</p>}
        {dossier.kind === "candidate" && !dossier.whatIsWrong && (
          <p className="mm-dossier-note">
            This lead came from the deterministic pass. When the AI review confirms it, the
            confirmed leaf under the red team carries the full record and the fix prompt.
          </p>
        )}
      </div>

      {agreement && <p className="mm-agreement">corroborated by {agreement}</p>}

      {fixable ? (
        <button type="button" className="mm-cta" onClick={copyPrompt}>
          <Icon name={copied ? "check" : "copy"} size={13} aria-hidden="true" />
          {copied ? "fix prompt copied" : "Copy fix prompt"}
        </button>
      ) : null}
    </div>
  );
}

/* --- transcript drawer -------------------------------------------------------- */

function TranscriptDrawer({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="absolute inset-0 z-40 flex flex-col">
      <button type="button" className="mm-scrim" onClick={onClose} aria-label="Close transcript" />
      <div className="mm-drawer">{children}</div>
    </div>
  );
}

/* --- styles ---------------------------------------------------------------------- */

const mmStyles = `
/* Canvas: one paper instrument surface inside the light page. Ink on white —
   the graph reads like annotations on paper rather than an overlay screen. */
.mm {
  background:
    radial-gradient(1200px 620px at 24% -12%, #FFFFFF 0%, #FBFCFD 52%, #F4F5F7 100%);
  color: #17181C;
  font-family: var(--font-body), system-ui, sans-serif;
}
.mm::before {
  /* faint measurement dot grid — the reference's instrument panel */
  content: "";
  position: absolute;
  inset: 0;
  background-image: radial-gradient(rgba(23, 24, 28, 0.14) 1.5px, transparent 1.5px);
  background-size: 24px 24px;
  pointer-events: none;
}
.mm-kicker {
  font-family: var(--font-mono);
  font-size: 10.5px;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #6A7480;
}
.mm-kicker-num { color: #17181C; margin-right: 6px; }
.mm-stat { color: #6A7480; }
@keyframes mm-blink { 0%, 100% { opacity: 1; } 50% { opacity: 0.3; } }
.mm-scanline {
  position: relative;
  width: 90px; height: 2px; border-radius: 2px;
  background: rgba(23, 24, 28, 0.08);
  overflow: hidden;
}
.mm-scanline span {
  position: absolute; top: 0; bottom: 0; left: -40%; width: 34%;
  background: linear-gradient(90deg, transparent, ${ACCENT}66, transparent);
  animation: mm-sweep 2.8s ease-in-out infinite;
}
@keyframes mm-sweep { 0% { left: -40%; } 100% { left: 110%; } }

.mm-scroll { scrollbar-width: thin; scrollbar-color: rgba(23,24,28,0.16) transparent; }
.mm-scroll::-webkit-scrollbar { width: 8px; height: 8px; }
.mm-scroll::-webkit-scrollbar-thumb { background: rgba(23,24,28,0.14); border-radius: 8px; }

.mm-svg { pointer-events: none; }
.mm-edge {
  fill: none;
  /* pathLength=1: one dash spans the whole curve, so the offset animation
     draws it left→right; at offset 0 the dash covers everything. */
  stroke-dasharray: 1 1;
  stroke: rgba(23, 24, 28, 0.20);
  stroke-width: 1.25;
  animation: mm-draw 640ms cubic-bezier(0.32, 0.72, 0, 1) both;
}
.mm-edge-dashed {
  stroke-dasharray: 4 4;
  opacity: 0.52;
  animation: none;
}
/* Vulnerability lines: red — the edge and its arrowhead carry the warning. */
.mm-edge-vuln { stroke: rgba(229, 72, 77, 0.62); }
.mm-edge-sel { stroke: ${ACCENT}; opacity: 0.95; }
@keyframes mm-draw {
  from { stroke-dashoffset: 1; }
  to { stroke-dashoffset: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .mm-edge { animation: none; stroke-dashoffset: 0; }
}

/* Selection story: connected review → fix boxes grown from the selected pill.
   Edges are solid 2px green — the chain must read as lines drawn on the map,
   not as dotted texture; only the re-scan stub is dashed. */
.mm-story-svg { z-index: 1; }
.mm-story-edge {
  fill: none;
  stroke: #109862;
  stroke-width: 2;
  animation: mm-draw 640ms cubic-bezier(0.32, 0.72, 0, 1) both;
}
.mm-story-edge-dashed { stroke-dasharray: 5 4; opacity: 0.7; animation: none; }
@media (prefers-reduced-motion: reduce) {
  .mm-story-edge { animation: none; stroke-dashoffset: 0; }
}
.mm-story-wrap {
  position: absolute;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 20px;
}
.mm-story {
  border: 1px solid rgba(23, 24, 28, 0.14);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.97);
  backdrop-filter: blur(6px);
  padding: 12px 14px;
  box-shadow: 0 14px 36px rgba(10, 12, 16, 0.12);
  animation: mm-slide 240ms cubic-bezier(0.32, 0.72, 0, 1) both;
}
.mm-story-fix { border-color: rgba(16, 152, 98, 0.42); }
@media (prefers-reduced-motion: reduce) {
  .mm-story { animation: none; }
}
.mm-story-head { display: flex; align-items: baseline; gap: 10px; min-height: 14px; }
.mm-story-kicker {
  flex-shrink: 0;
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #6A7480;
}
.mm-story-kicker-green { color: #0E7A4E; }
.mm-story-loc {
  margin-left: auto;
  min-width: 0;
  font-family: var(--font-mono);
  font-size: 9.5px;
  color: #6A7480;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.mm-story-title {
  font-size: 13.5px;
  font-weight: 600;
  letter-spacing: -0.01em;
  margin: 5px 0 4px;
}
.mm-story-p { font-size: 12.5px; line-height: 1.5; color: #3A3F45; margin: 6px 0 0; }
.mm-story-p .mm-kicker-red,
.mm-story-p .mm-kicker-amber,
.mm-story-p .mm-kicker-green {
  /* the dossier styles these as absolute corner labels; inline fits the story */
  position: static;
  display: inline-block;
  font-size: 9.5px;
  margin-right: 6px;
  transform: translateY(-1px);
}
.mm-story-note { font-size: 12px; line-height: 1.5; color: #6A7480; margin: 4px 0 0; }
.mm-story-more {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  margin-top: 9px;
  padding: 0;
  border: 0;
  background: none;
  font-size: 11px;
  font-weight: 600;
  color: #17181C;
  cursor: pointer;
}
.mm-story-more:hover { color: #0E7A4E; }
.mm-story-cta { margin-top: 10px; width: 100%; justify-content: center; }
.mm-story-cta-done { border-color: #109862; background: #109862; }
.mm-story-verify {
  align-self: flex-start;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 10px;
  border: 1px dashed rgba(16, 152, 98, 0.6);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.9);
  color: #0E7A4E;
  font-size: 11.5px;
  font-weight: 600;
  text-decoration: none;
}
.mm-story-verify:hover { border-style: solid; background: #F2FAF6; }

/* The scan's state word and the bar's closing actions moved up into the
   dark top bar — they live in globals.css now (.ref-liveline, .ref-navbtn);
   the strip that carried them is retired, and the map owns its full canvas. */

.mm-summary-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #109862;
  flex-shrink: 0;
}

/* Completion nudge: the toast that teaches the map's one interaction. */
.mm-nudge {
  position: absolute;
  top: 18px;
  right: 16px;
  z-index: 40;
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: min(330px, calc(100% - 32px));
  padding: 12px 13px;
  border: 1px solid rgba(23, 24, 28, 0.14);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.97);
  backdrop-filter: blur(6px);
  box-shadow: 0 18px 48px rgba(10, 12, 16, 0.18);
  animation: mm-slide 240ms cubic-bezier(0.32, 0.72, 0, 1) both;
}
@media (prefers-reduced-motion: reduce) {
  .mm-nudge { animation: none; }
}
.mm-nudge-copy { min-width: 0; }
.mm-nudge-copy strong {
  display: block;
  font-size: 12.5px;
  font-weight: 650;
  letter-spacing: -0.01em;
  color: #17181C;
  margin-bottom: 2px;
}
.mm-nudge-copy p {
  margin: 0;
  font-size: 12px;
  line-height: 1.45;
  color: #3A3F45;
}
.mm-nudge-x {
  margin-left: auto;
  flex-shrink: 0;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  padding: 0;
  border: 0;
  background: none;
  color: #79818D;
  cursor: pointer;
}
.mm-nudge-x:hover { color: #17181C; }

/* The coach: a red pointer resting beside the first vulnerability. */
.mm-coach {
  position: absolute;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 5px;
  pointer-events: none;
}
.mm-coach-arrow {
  flex-shrink: 0;
  transform: translateX(0);
  animation: mm-coach-nudge 1.15s ease-in-out infinite;
}
@keyframes mm-coach-nudge {
  0%, 100% { transform: translateX(0); }
  50% { transform: translateX(-3px); }
}
@media (prefers-reduced-motion: reduce) {
  .mm-coach-arrow { animation: none; }
}
.mm-coach-label {
  display: inline-flex;
  align-items: center;
  white-space: nowrap;
  padding: 4px 10px;
  border: 1px solid rgba(229, 72, 77, 0.35);
  border-radius: 999px;
  background: rgba(229, 72, 77, 0.055);
  color: #C63B40;
  font-family: var(--font-mono);
  font-size: 10px;
  font-weight: 600;
  letter-spacing: 0.04em;
  box-shadow: 0 2px 8px rgba(10, 12, 16, 0.06);
}

/* Pills: the mind-map nodes. Same coordinate space as the SVG. */
.mm-pill {
  position: absolute;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid rgba(23, 24, 28, 0.18);
  background: #FFFFFF;
  box-shadow: 0 1px 2px rgba(10, 12, 16, 0.05);
  font-size: 12px;
  line-height: 1.35;
  white-space: nowrap;
  overflow: hidden;
  color: #17181C;
  animation: mm-pop 340ms cubic-bezier(0.32, 0.72, 0, 1) both;
  transition: border-color 140ms ease, background-color 140ms ease;
}
@keyframes mm-pop {
  from { opacity: 0; transform: translateY(5px) scale(0.97); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
@media (prefers-reduced-motion: reduce) {
  .mm-pill { animation: none; }
}
.mm-pill:hover { border-color: rgba(23, 24, 28, 0.38); }
/* The project pill anchors the map: solid ink against the paper, echoing the
   black nav actions so the strongest element reads as the scan's subject. */
.mm-root {
  border-color: #17181C;
  background: #17181C;
  color: #F5F6F8;
  font-weight: 600;
  font-size: 12.5px;
  box-shadow: 0 2px 8px rgba(10, 12, 16, 0.22);
}
.mm-root .mm-pill-icon { color: #AFC5FF; }
.mm-root .mm-pill-meta { color: #9AA3B2; }
.mm-branch {
  background: rgba(23, 24, 28, 0.035);
  font-weight: 550;
}
.mm-pill-click { cursor: pointer; }
.mm-pill-click:hover { background: #F4F5F8; }
.mm-pill-dashed { border-style: dashed; opacity: 0.72; }
.mm-pill-sel {
  border-color: ${ACCENT};
  background: rgba(61, 125, 242, 0.09);
}
.mm-pill-icon { display: grid; place-items: center; color: #2F63E0; flex-shrink: 0; }
.mm-leaf .mm-pill-icon { color: #7A828F; }
.mm-dot { width: 7px; height: 7px; border-radius: 50%; flex-shrink: 0; }
.mm-pill-label {
  overflow: hidden; text-overflow: ellipsis; min-width: 0;
}
.mm-pill-meta { margin-left: auto; font-family: var(--font-mono); font-size: 10px; color: #79818D; }
.mm-badge {
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 600;
  padding: 1px 5px;
  border-radius: 999px;
  border: 1px solid currentColor;
  flex-shrink: 0;
}
.mm-shimmer-dot {
  width: 5px; height: 5px; border-radius: 50%;
  margin-left: auto; margin-right: 2px;
  background: #9AA3AE;
  animation: mm-blink 1.4s ease-in-out infinite;
}

/* Dossier: the vulnerability card, right of the canvas, above the footer. */
.mm-dossier {
  position: absolute;
  right: 14px;
  bottom: 46px;
  z-index: 30;
  width: 320px;
  max-height: min(64vh, 440px);
  overflow-y: auto;
  border: 1px solid rgba(23, 24, 28, 0.14);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.97);
  backdrop-filter: blur(6px);
  padding: 12px 13px;
  box-shadow: 0 18px 48px rgba(10, 12, 16, 0.18);
  animation: mm-slide 240ms cubic-bezier(0.32, 0.72, 0, 1) both;
  scrollbar-width: thin;
  scrollbar-color: rgba(23,24,28,0.16) transparent;
}
@keyframes mm-slide {
  from { opacity: 0; transform: translateY(6px); }
  to { opacity: 1; transform: translateY(0); }
}
@media (prefers-reduced-motion: reduce) { .mm-dossier { animation: none; } }
.mm-chip {
  display: inline-flex;
  font-family: var(--font-mono);
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.07em;
  text-transform: uppercase;
  border: 1px solid currentColor;
  border-radius: 4px;
  padding: 1.5px 6px;
}
.mm-chip-dim {
  color: #6A7480;
  border-color: rgba(23, 24, 28, 0.18);
  border-style: dashed;
  font-weight: 500;
}
.mm-close {
  color: #79818D;
  display: grid;
  place-items: center;
  width: 20px; height: 20px;
  border-radius: 5px;
  cursor: pointer;
}
.mm-close:hover { color: #17181C; background: rgba(23, 24, 28, 0.06); }
.mm-dossier-title {
  margin-top: 7px;
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.35;
  color: #17181C;
}
.mm-dossier-loc {
  margin-top: 3px;
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: #7A828F;
  word-break: break-all;
}
.mm-dossier-space { margin-top: 9px; display: grid; gap: 8px; }
.mm-dossier-space p {
  font-size: 12px;
  line-height: 1.55;
  color: #3E4652;
  padding-left: 34px;
  position: relative;
}
.mm-kicker-red, .mm-kicker-amber, .mm-kicker-green {
  position: absolute;
  left: 0;
  top: 1px;
  font-family: var(--font-mono);
  font-size: 9px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}
.mm-kicker-red { color: #E5484D; }
.mm-kicker-amber { color: #B45309; }
.mm-kicker-green { color: #109862; }
.mm-exploit {
  font-family: var(--font-mono) !important;
  font-size: 11px !important;
  color: #6A7480 !important;
  word-break: break-word;
}
.mm-dossier-note {
  color: #8B92A0 !important;
}
.mm-agreement {
  margin-top: 9px;
  font-family: var(--font-mono);
  font-size: 10px;
  color: #7A828F;
}
.mm-cta {
  margin-top: 11px;
  width: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  border-radius: 8px;
  border: 1px solid #17181C;
  background: #17181C;
  color: #F5F6F8;
  font-size: 12px;
  font-weight: 600;
  padding: 7px 10px;
  cursor: pointer;
  transition: background-color 120ms ease, border-color 120ms ease;
}
.mm-cta:hover { background: #2B2E34; border-color: #2B2E34; }
.mm-ghost-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  border-radius: 8px;
  border: 1px solid rgba(23, 24, 28, 0.18);
  background: #FFFFFF;
  color: #3E4652;
  font-size: 11.5px;
  font-weight: 500;
  padding: 6px 11px;
  cursor: pointer;
  transition: border-color 120ms ease, color 120ms ease;
}
.mm-ghost-btn:hover { border-color: rgba(23, 24, 28, 0.36); color: #17181C; }

/* Transcript drawer */
.mm-scrim {
  position: absolute; inset: 0;
  background: rgba(244, 245, 247, 0.55);
  border: 0; cursor: pointer;
}
.mm-drawer {
  position: absolute;
  inset: 10px;
  border-radius: 12px;
  border: 1px solid rgba(23, 24, 28, 0.14);
  background: rgba(255, 255, 255, 0.99);
  overflow-y: auto;
  padding: 14px;
  box-shadow: 0 18px 48px rgba(10, 12, 16, 0.12);
  animation: mm-slide 200ms cubic-bezier(0.32, 0.72, 0, 1) both;
  scrollbar-width: thin;
  scrollbar-color: rgba(23,24,28,0.16) transparent;
}
/* Loglines inside the paper drawer share the ink palette: the report's
   light ".logline" ramp is tuned for the same ground, so it applies
   directly — only the level tints are re-tuned for text-on-white. */
.mm-line {
  display: flex;
  gap: 10px;
  padding: 2.5px 0;
  font-size: 11.5px;
  line-height: 1.5;
}
.mm-line-ts {
  flex-shrink: 0;
  width: 56px;
  font-family: var(--font-mono);
  color: #5F6672;
}
.mm-line-agent {
  flex-shrink: 0;
  width: 62px;
  font-family: var(--font-mono);
  font-size: 10.5px;
  color: #79818D;
}
.mm-line-msg { color: #3E4652; min-width: 0; overflow-wrap: anywhere; }
.mm-lv-error .mm-line-msg { color: #C03434; }
.mm-lv-warn .mm-line-msg { color: #9A6700; }
.mm-lv-success .mm-line-msg { color: #0F7B4F; }
@media (max-width: 640px) {
  .mm-dossier { left: 12px; right: 12px; width: auto; }
}
`;
