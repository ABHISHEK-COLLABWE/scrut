"use client";

import { useEffect, useState } from "react";
import ScanGraph from "@/components/ScanGraph";
import { DEMO_FINDINGS, DEMO_PANEL, DEMO_TARGET } from "@/lib/demo-data";
import type { GraphEventLike } from "@/lib/scan-graph";

/**
 * The preview's data: real demo-report findings (the same module /scan/demo
 * replays, so the picture cannot drift from the product), arranged into the
 * pipeline's graph-meta vocabulary. The file list is a plausible shape for a
 * small Express app; scanner candidates split into the ones the review
 * confirmed (whose paths match findings) and a couple it safely cleared.
 */

const DEMO_FILES = [
  "package.json", "server.js", "config.js", ".env",
  "routes/admin.js", "routes/users.js", "routes/upload.js",
  "middleware/session.js", "middleware/rate-limit.js",
  "db.js", "models/user.js", "models/token.js",
  "utils/validator.js", "utils/logger.js", "services/auth.js",
  "services/mailer.js", "views/reset.jade", "public/app.js",
  "public/css/main.css", "tests/auth.test.js",
  "README.md", "Dockerfile", "docker-compose.yml",
];

// Two candidates the review examined and did not confirm — the dashed nodes
// that stay on the graph as "checked, safe", exactly what the real pipeline
// posts via graph-scanners.
const DEMO_CANDIDATES = [
  {
    id: "eslint-security|eval|services/auth.js|41",
    title: "eval used on user-provided input",
    severity: "high",
    path: "services/auth.js",
    lines: "41",
    confidence: 55,
    tool: "eslint-security",
  },
  {
    id: "pg-scan|sql-concat|routes/users.js|88",
    title: "Possible SQL built from string concat",
    severity: "medium",
    path: "routes/users.js",
    lines: "88",
    confidence: 40,
    tool: "semgrep",
  },
];

function buildPreviewEvents(): GraphEventLike[] {
  const ts = new Date(Date.now() - 60_000).toISOString();
  const ev = (agent: string, message: string, meta?: unknown, level = "info"): GraphEventLike => ({
    ts, agent, level, message, ...(meta ? { meta } : {}),
  });

  const findings = DEMO_FINDINGS.map((f) => ({
    id: f.id,
    title: f.title,
    severity: f.severity,
    path: f.path,
    lines: f.lines,
    confidence: f.confidence ?? null,
    whatIsWrong: f.whatIsWrong,
    whyItMatters: f.whyItMatters,
    howToFix: f.howToFix,
    attackType: f.attackType,
    cwe: f.cwe,
    models: f.models,
    corroboration: f.corroboration ?? null,
  }));

  // Every scanner candidate whose (path, near-line) the review confirmed is
  // represented in the findings; the candidate list deliberately includes
  // them, and confirmation matching is the graph's own job.
  const candidates = [
    ...DEMO_FINDINGS.map((f) => ({
      id: `scan|${f.cwe ?? "-"}|${f.path ?? "-"}|${String(f.lines ?? "-").split("-")[0]}`,
      title: f.title,
      severity: f.severity,
      path: f.path,
      lines: String(f.lines ?? "").split("-")[0] || null,
      confidence: f.confidence ?? 90,
      tool:
        f.source === "secrets"
          ? "gitleaks"
          : f.cwe === "CWE-89"
            ? "semgrep"
            : "eslint-security",
    })),
    ...DEMO_CANDIDATES,
  ];

  // One presence audit, so the preview exercises the third band (the
  // dashed category-tinted nodes, and the popover's impact/evidence card)
  // the same way the live pipeline publishes it — beside the security work.
  return [
    ev("SYSTEM", `Scan of ${DEMO_TARGET} started`, { kind: "graph-root", name: DEMO_TARGET, remote: false }),
    ev("SCANNER", `Extracted ${DEMO_FILES.length} files`, {
      kind: "graph-files",
      files: DEMO_FILES.map((p) => ({ path: p, ext: p.split(".").pop() ?? "" })),
      total: DEMO_FILES.length,
      truncated: false,
    }),
    ev("PRESENCE", "Presence audit done: 2 recommendation(s), 1 high-impact", {
      kind: "graph-presence",
      recommendations: [
        {
          id: "presence-seo-sitemap-1",
          category: "seo",
          impact: "high",
          title: "Sitemap and robots.txt missing — public pages are uncrawlable",
          whatIsWrong: "The archive ships no sitemap.xml or robots.txt, so crawlers discover routes only by guessing links.",
          whyItMatters: "Organic discovery stalls: pages stay out of the index for weeks instead of days, and a redesign never regains its old ranking.",
          howToFix: "Publish robots.txt pointing to app.com/sitemap.xml and generate sitemap.xml from the route table.",
          evidence: "No sitemap.xml / robots.txt found in the archive.",
        },
        {
          id: "presence-brand-meta-1",
          category: "brand",
          impact: "low",
          title: "Brand metadata incomplete on detail routes",
          whatIsWrong: "Per-route OG title/image pairs are missing, so shared links fall back to a bare domain card.",
          whyItMatters: "Shared links unbranded read as an untrusted destination — clickthrough measurably drops.",
          howToFix: "Set generateMetadata per route with the route's title, description and a 1200×630 share image.",
          evidence: "No og:title in the archive's HTML.",
        },
      ],
      total: 2,
    }),
    ev("SCANNER", `Deterministic pass done: ${candidates.length} raw finding(s)`, {
      kind: "graph-scanners",
      tools: ["gitleaks", "semgrep", "eslint-security"],
      candidates,
      total: candidates.length,
      truncated: false,
    }),
    ev("SYSTEM", `Analyst starting: ${DEMO_PANEL.join(", ")}`, { kind: "graph-analyst", analyst: DEMO_PANEL.join(", ") }),
    ev("SYSTEM", `Field report: ${findings.length} issue(s) confirmed`, {
      kind: "graph-findings",
      findings,
      total: findings.length,
      truncated: false,
    }),
  ];
}

export default function GraphPreview() {
  // Built post-mount: the module would stamp the event timestamps at two
  // different moments (server render, client bundle), and any timestamp that
  // reaches the DOM would hydrate mismatched. A preview page — the frame's
  // delay costs nothing.
  const [events, setEvents] = useState<GraphEventLike[] | null>(null);
  useEffect(() => setEvents(buildPreviewEvents()), []);
  if (events === null) return null;
  return <ScanGraph events={events} status="done" done failed={false} />;
}
