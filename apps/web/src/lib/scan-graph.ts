/**
 * The scan graph's data model.
 *
 * During a scan, structured graph payloads ride transcript events' `meta`
 * field (see the pipeline's `graph-*` kinds and the events route, which
 * forwards them untouched). One stream, two consumers: the log reads
 * `message`, the graph reads `meta`. This module turns that meta stream into
 * the state the <ScanGraph /> draws — root, file ring, scanner candidates and
 * confirmed findings — and computes the layout that gives the canvas its
 * deterministic shape.
 *
 * Parsing is defensive by not being clever: anything without a recognised
 * `kind` is ignored (it is real transcript data for the log), while malformed
 * `meta` on a known kind degrades to empty lists rather than throwing — a
 * graph that renders short beats a crash mid-scan.
 */

/* --- wire types --------------------------------------------------------- */

export interface GraphRootMeta {
  kind: "graph-root";
  name: string;
  remote: boolean;
}

export interface GraphFilesMeta {
  kind: "graph-files";
  files: { path: string; ext: string }[];
  total: number;
  truncated: boolean;
}

export interface GraphCandidateMeta {
  id: string;
  title: string;
  severity: string;
  path: string | null;
  lines: string | null;
  confidence: number | null;
  tool: string;
}

export interface GraphScannersMeta {
  kind: "graph-scanners";
  tools: string[];
  candidates: GraphCandidateMeta[];
  total: number;
  truncated: boolean;
}

export interface GraphAnalystMeta {
  kind: "graph-analyst";
  analyst: string;
}

export interface GraphFindingMeta {
  id: string;
  title: string;
  severity: string;
  path: string | null;
  lines: string | null;
  confidence: number | null;
  whatIsWrong: string | null;
  whyItMatters: string | null;
  howToFix: string | null;
  attackType: string | null;
  cwe: string | null;
  exploitPath?: string | null;
  models: string[] | null;
  corroboration: number | null;
}

export interface GraphFindingsMeta {
  kind: "graph-findings";
  findings: GraphFindingMeta[];
  total: number;
  truncated: boolean;
  /** Per-kind transcript-insert timings (n/mean/max, ms) — pacing telemetry. */
  writeMs?: Record<string, { n: number; mean: number; max: number }>;
}

/**
 * One confirmed finding, riding its own event row.
 *
 * The pipeline posts findings one at a time as the review concludes so the
 * graph draws each connector live — the discovery map, told at discovery
 * speed. The graph-finding sare cumulative with the aggregate event below:
 * the client dedupes by id, and the aggregate stays a replay backstop for
 * streams opened mid-scan.
 */
export interface GraphFindingSingleMeta {
  kind: "graph-finding";
  finding: GraphFindingMeta;
}

export interface GraphPresenceRecMeta {
  id: string;
  category: "seo" | "aeo" | "brand";
  impact: "high" | "medium" | "low";
  title: string;
  whatIsWrong: string;
  whyItMatters: string;
  howToFix: string;
  evidence: string;
  targetPath?: string;
}

export interface GraphPresenceMeta {
  kind: "graph-presence";
  recommendations: GraphPresenceRecMeta[];
  total: number;
}

export type GraphMeta =
  | GraphRootMeta
  | GraphFilesMeta
  | GraphScannersMeta
  | GraphAnalystMeta
  | GraphFindingsMeta
  | GraphFindingSingleMeta
  | GraphPresenceMeta;

/* --- state -------------------------------------------------------------- */

export interface ScanGraphState {
  root: GraphRootMeta | null;
  files: GraphFilesMeta["files"];
  filesTotal: number;
  filesTruncated: boolean;
  candidates: GraphCandidateMeta[];
  candidatesTotal: number;
  candidatesTruncated: boolean;
  scannerTools: string[];
  analyst: string | null;
  findings: GraphFindingMeta[];
  findingsTotal: number;
  findingsTruncated: boolean;
  presence: GraphPresenceRecMeta[];
  status: "running" | "done" | "failed";
}

export const EMPTY_GRAPH_STATE: ScanGraphState = {
  root: null,
  files: [],
  filesTotal: 0,
  filesTruncated: false,
  candidates: [],
  candidatesTotal: 0,
  candidatesTruncated: false,
  scannerTools: [],
  analyst: null,
  findings: [],
  findingsTotal: 0,
  findingsTruncated: false,
  presence: [],
  status: "running",
};

/** Keep a ScanEvent `meta` payload only if it is one of ours. */
export function parseGraphMeta(meta: unknown): GraphMeta | null {
  if (!meta || typeof meta !== "object") return null;
  const kind = (meta as { kind?: unknown }).kind;
  if (typeof kind !== "string" || !kind.startsWith("graph-")) return null;
  return meta as GraphMeta;
}

/**
 * Fold one transcript event carrying graph meta into the state. Findings that
 * arrive without the scanners' event (offline analyst, URL scans) are fine —
 * each branch only touches its own fields.
 */
export function applyGraphMeta(state: ScanGraphState, meta: GraphMeta): ScanGraphState {
  switch (meta.kind) {
    case "graph-root":
      return { ...state, root: meta };
    case "graph-files":
      return {
        ...state,
        files: meta.files,
        filesTotal: meta.total,
        filesTruncated: meta.truncated,
      };
    case "graph-scanners": {
      // One row per candidate id. An older scan may have stored two raw hits
      // from the same rule on the same line — both fold into the tree unless
      // the fold drops the repeat; a duplicate id reaches React as two
      // children sharing a key.
      const seen = new Set<string>();
      const candidates = meta.candidates.filter((c) => {
        if (seen.has(c.id)) return false;
        seen.add(c.id);
        return true;
      });
      return {
        ...state,
        scannerTools: meta.tools,
        candidates,
        candidatesTotal: meta.total,
        candidatesTruncated: meta.truncated,
      };
    }
    case "graph-analyst":
      return { ...state, analyst: meta.analyst };
    case "graph-findings":
      return {
        ...state,
        findings: meta.findings,
        findingsTotal: meta.total,
        findingsTruncated: meta.truncated,
      };
    case "graph-finding": {
      // The one-by-one stream: append (deduped by id) when the finding is not
      // already on the graph, so singles that lag an aggregate event — or the
      // aggregate that arrives last at the end of a race — both end whole.
      if (state.findings.some((f) => f.id === meta.finding.id)) return state;
      return { ...state, findings: [...state.findings, meta.finding] };
    }
    case "graph-presence":
      return { ...state, presence: meta.recommendations };
  }
}

export interface GraphEventLike {
  ts: string;
  agent: string;
  level: string;
  message: string;
  meta?: unknown;
}

/** Reduce a full event transcript (live or replayed) to graph state. */
export function scanGraphFromEvents(events: GraphEventLike[]): ScanGraphState {
  let state = EMPTY_GRAPH_STATE;
  for (const e of events) {
    const meta = parseGraphMeta(e.meta);
    if (!meta) {
      // A `status`-ish synthetic event is not a transcript row, but the caller
      // can pass statuses separately; meta-less rows do not concern us.
      continue;
    }
    state = applyGraphMeta(state, meta);
  }
  return state;
}

/* --- confirmation -------------------------------------------------------- */

/** `lines` is usually a bare start line; keep any leading number. */
function lineNumber(lines: string | null | undefined): number | null {
  if (!lines) return null;
  const m = /^\D*(\d+)/.exec(lines);
  return m ? Number(m[1]) : null;
}

/**
 * Does a confirmed finding subsume a scanner candidate?
 *
 * The consolidation that produced the findings matched candidates to the
 * panel's verdicts by file and nearby line; the graph needs the inverse map so
 * a candidate node flips to its confirmed styling instead of duplicating it.
 * Title equality is the fallback for path-less candidates (URL scans), but a
 * path-bearing candidate never matches on title alone — the file is the
 * identity.
 */
export function candidateConfirmedBy(
  candidate: GraphCandidateMeta,
  findings: GraphFindingMeta[]
): GraphFindingMeta | null {
  if (!candidate.path) {
    return findings.find((f) => f.title === candidate.title) ?? null;
  }
  const start = lineNumber(candidate.lines);
  const inFile = findings.filter((f) => f.path === candidate.path);
  if (inFile.length === 0) return null;
  return (
    inFile.find((f) => {
      const line = lineNumber(f.lines);
      return start != null && line != null && Math.abs(line - start) <= 10;
    }) ??
    inFile[0] ??
    null
  );
}

/* --- layout -------------------------------------------------------------- */

export interface PositionedLeaf {
  kind: "file" | "candidate" | "finding" | "presence";
  /** Identity for React keys and hit-testing. */
  key: string;
  file?: GraphFilesMeta["files"][number];
  candidate?: GraphCandidateMeta;
  finding?: GraphFindingMeta;
  presence?: GraphPresenceRecMeta;
  x: number;
  y: number;
}

export interface ScanGraphLayout {
  leaves: PositionedLeaf[];
  edgePaths: string[];
}

// Canvas geometry, in SVG units. The root sits left of centre and every leaf
// fans out to the right on an elliptical band — the reference mind-map's
// geometry: one hub, curved connectors wrapping from the top around to the
// bottom, leaves arranged on nested rings rather than in a grid.
// Deliberately deterministic (no force simulation): the same scan events must
// draw the same picture on every machine, and with up to 240 file dots a
// simulation would thrash the fan frame by frame at 60 fps.
export const GRAPH_W = 1120;
export const GRAPH_H = 580;
const ROOT = { x: 150, y: GRAPH_H / 2 };
// The fan is elliptical so leaves stay inside the canvas at every angle: a
// circular fan of radius 460 would push ±78°-angled leaves ~180px past the
// bottom edge. Units of the full ellipse; a leaf at k=.78, a=-78° tops out at
// y ≈ 41 and x ≈ 302 — inside with margin.
const RX = 930;
const RY = 252;
// Degrees from the hub the fan sweeps: -78 (upper right, near the canvas top)
// wraps clockwise to +78. Groups claim slices of this sweep proportional to
// their size, in traversal order files → candidates → findings, so a scan
// early in its run (files only) still wraps the whole fan, and once findings
// land they own the lower arc where room and prominence reward them.
const SWEEP = { from: -78, to: 78 };
const MIN_BAND = 12;

function polar(cx: number, cy: number, kx: number, deg: number): [number, number] {
  const rad = (deg * Math.PI) / 180;
  return [cx + RX * kx * Math.cos(rad), cy + RY * Math.sin(rad)];
}

const PRESENCE_BAND_KX: Record<"seo" | "aeo" | "brand", number> = {
  // The presence audit draws on the innermost band (inside the findings): each
  // category gets its own radial position so a mixed audit reads by ring.
  seo: 0.44,
  aeo: 0.40,
  brand: 0.36,
};

/** Curved connector from the hub to a leaf: quadratic through a lifted point. */
function edgePath(cx: number, cy: number, x: number, y: number): string {
  const mx = (cx + x) / 2;
  const my = (cy + y) / 2;
  // Lift the control point along the ellipse's tangent so the line bows
  // around the hub like the reference's arcs instead of looking like spokes.
  const nx = x - cx;
  const ny = y - cy;
  const len = Math.hypot(nx, ny) || 1;
  // Bow direction: outward from the hub. On this canvas outward is to the
  // right of the radial direction, achieved by reflecting the tangent.
  const bow = 26;
  const qx = mx - (ny / len) * bow;
  const qy = my + (nx / len) * bow;
  return `M ${cx} ${cy} Q ${qx.toFixed(1)} ${qy.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}`;
}

/** Split [from,to] into `n` sized slices proportional to `sizes`, sequential. */
function sliceSweep(
  from: number,
  to: number,
  sizes: number[],
  minAnglePerSlice: number
): Array<{ from: number; to: number }> {
  const span = to - from;
  const total = Math.max(1, sizes.reduce((a, b) => a + b, 0));
  // A minimum per group keeps a two-finding scan from being squeezed into a
  // sliver when a 240-file repo dwarfs it.
  const shares = sizes.map((s) => Math.max(s / total * span, minAnglePerSlice));
  const shareTotal = shares.reduce((a, b) => a + b, 0);
  const scale = span / shareTotal;
  const out: Array<{ from: number; to: number }> = [];
  let cursor = from;
  for (const s of shares) {
    const w = s * scale;
    out.push({ from: cursor, to: cursor + w });
    cursor += w;
  }
  return out;
}

function spread(count: number, band: { from: number; to: number }): number[] {
  if (count <= 0) return [];
  if (count === 1) return [(band.from + band.to) / 2];
  const step = (band.to - band.from) / (count - 1);
  return Array.from({ length: count }, (_, i) => band.from + step * i);
}

/**
 * Position every leaf the children of a single scan state produce.
 */
export function computeGraphLayout(state: ScanGraphState): ScanGraphLayout {
  const leaves: PositionedLeaf[] = [];
  const { root } = state;
  const cx = root?.remote ? ROOT.x - 25 : ROOT.x;
  const cy = ROOT.y;

  const bands = sliceSweep(
    SWEEP.from,
    SWEEP.to,
    [Math.max(state.files.length, 1), Math.max(state.candidates.length, 1), Math.max(state.findings.length, 1), Math.max(state.presence.length, 1)],
    MIN_BAND
  );
  // sliceSweep always returns one slice per size entry; the fallbacks below
  // exist for TS's indexed-access caution only and never fire.
  const fileBand = bands[0] ?? { from: SWEEP.from, to: SWEEP.to };
  const candBand = bands[1] ?? { from: SWEEP.to, to: SWEEP.to };
  const findBand = bands[2] ?? { from: SWEEP.to, to: SWEEP.to };
  const presBand = bands[3] ?? { from: SWEEP.to, to: SWEEP.to };

  const fileAngles = spread(state.files.length, fileBand);
  state.files.forEach((file, i) => {
    // File dots ride the outermost ring with a radial ripple so a dense repo
    // reads as a woven arc instead of a perfect ring of dots.
    const kx = 1 - ((i % 3) - 1) * 0.035;
    const [x, y] = polar(cx, cy, kx, fileAngles[i] ?? 0);
    leaves.push({ kind: "file", key: `f:${file.path}`, file, x, y });
  });

  const candAngles = spread(state.candidates.length, candBand);
  state.candidates.forEach((candidate, i) => {
    const kx = i % 2 === 0 ? 0.72 : 0.64;
    const [x, y] = polar(cx, cy, kx, candAngles[i] ?? 0);
    leaves.push({ kind: "candidate", key: `c:${candidate.id}`, candidate, x, y });
  });

  const findAngles = spread(state.findings.length, findBand);
  state.findings.forEach((finding, i) => {
    const kx = 0.55 - (i % 3) * 0.06;
    const [x, y] = polar(cx, cy, kx, findAngles[i] ?? 0);
    leaves.push({ kind: "finding", key: `d:${finding.id}:${i}`, finding, x, y });
  });

  // Presence recommendations: the web-visibility arm of the audit, riding the
  // innermost band. Each of the three checks has its own radial position, so
  // a card reads its category at a glance: how visible the app's surface is.
  const presAngles = spread(state.presence.length, presBand);
  state.presence.forEach((rec, i) => {
    const [x, y] = polar(cx, cy, PRESENCE_BAND_KX[rec.category], presAngles[i] ?? 0);
    leaves.push({ kind: "presence", key: `p:${rec.id}`, presence: rec, x, y });
  });

  return {
    leaves,
    edgePaths: leaves.map((l) => edgePath(cx, cy, l.x, l.y)),
  };
}

export const GRAPH_ROOT_POINT = ROOT;
