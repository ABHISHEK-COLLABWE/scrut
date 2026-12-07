import { createWriteStream } from "node:fs";
import { mkdir, open, readFile, rm, stat, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline as streamPipeline } from "node:stream/promises";
import {
  consolidateFindings,
  enrichFinding,
  heuristicVerdict,
  normalizeRaw,
  riskScore,
  type Finding,
} from "@scrut/core";
import { runDeterministicScanners, runLiveDast, runZapScan } from "@scrut/scanners";
import {
  createAnalystFromEnv,
  type AnalystContext,
  type AnalystEvent,
  type AnalystResult,
} from "@scrut/analyst";
import { data } from "@scrut/db";
import { UserSafeError, userSafeFailureLine } from "../failure.js";
import { deleteArchive, getArchive } from "../archive-store.js";
import { runPresenceAudit } from "../presence-node.js";
import { probePublicTarget, validateTargetUrl } from "../url-target.js";
import { purgeSupersededRuns } from "../scans.js";
import { trackFunnel } from "../funnel.js";
import type { PresenceRecommendation } from "../presence.js";
import { extractZip, preflightZipFile, UnsafeArchiveError } from "./extract.js";
import { configuredUploadMb } from "../upload-limit.js";
import { formatMb } from "../zip-limits.js";
import { buildRepoMap } from "./repomap.js";

/**
 * The scan pipeline.
 *
 * This runs in the standalone scan worker, not in the request that accepted
 * the upload. The request only stores the bytes and enqueues a `scan_jobs`
 * row; `scripts/scan-worker.ts` claims the row, renews its lease, and calls
 * this pipeline. Production never takes the local-only inline fallback.
 *
 * The pure-JavaScript scanners still run in-process; tools that need a binary
 * (gitleaks, nuclei, semgrep) are reported as skipped when the worker host
 * has not installed them. Nothing is silently counted as a clean result.
 *
 * Everything durable goes to Convex, which is also what the UI reads, so a
 * scan survives the worker being frozen or recycled mid-run: the report is
 * rebuilt from stored rows, and the status poll in the event stream terminates
 * clients when a scan can no longer progress.
 */

/**
 * Scratch space for extraction.
 *
 * Defaults to the OS temp directory rather than a project-relative folder:
 * serverless filesystems are read-only apart from /tmp, and the worker image
 * points this at its writable scratch volume (UPLOAD_DIR).
 */
const UPLOAD_DIR = process.env.UPLOAD_DIR?.trim()
  ? // A relative UPLOAD_DIR (e.g. `./data/uploads`, authored for a volume
    // layout) silently breaks every consumer that requires an absolute path —
    // ESLint's `cwd` rejects one with "'cwd' must be an absolute path". Resolve
    // against the process cwd so the value stays portable.
    resolve(process.env.UPLOAD_DIR.trim())
  : join(tmpdir(), "scrut");
const WORK_DIR = join(UPLOAD_DIR, "work");
const MAX_ARCHIVE_BYTES =
  configuredUploadMb(process.env.MAX_UPLOAD_MB) * 1024 * 1024;

/**
 * A scratch path for one assembled archive. Unique per call: two finalize
 * requests racing on one scan id each stream their own copy, and only the
 * winner's file is handed to the pipeline.
 */
export async function scratchArchivePath(scanId: string): Promise<string> {
  await mkdir(WORK_DIR, { recursive: true });
  return join(WORK_DIR, `${scanId}-${randomUUID()}.zip`);
}

export interface ScanJobData {
  scanId: string;
  /**
   * Archive bytes already assembled and validated by ingestion (chunked
   * finalize). When present, the pipeline skips re-downloading the slices —
   * same invocation, so the bytes are still in memory.
   */
  archive?: Uint8Array;
  /**
   * Archive already assembled on disk by a caller that streamed it there
   * instead of buffering it. Preferred over `archive`: a large upload must
   * not pass through memory to be scanned.
   */
  archivePath?: string;
}

type EmitFn = (
  agent: string,
  level: "info" | "warn" | "error" | "success",
  message: string,
  meta?: Record<string, unknown>
) => void;

export interface ScanJobOptions {
  /** 1-based attempt number from the durable queue. */
  attempt?: number;
  /** Total attempts this job is allowed. */
  maxAttempts?: number;
}

/**
 * Errors that represent bad input, not a temporary infrastructure failure.
 * Retrying a corrupt zip or a private target just burns a worker slot.
 */
class TransientScanError extends Error {}

function isRetryableScanError(err: unknown): boolean {
  if (err instanceof UnsafeArchiveError) return false;
  if (err instanceof UserSafeError) return false;
  if (err && typeof err === "object" && (err as { name?: string }).name === "AbortError") {
    return true;
  }
  return true;
}

export async function processScanJob(
  jobData: ScanJobData,
  signal?: AbortSignal,
  options: ScanJobOptions = {}
): Promise<void> {
  const { scanId, archive: preloadedArchive, archivePath: preloadedPath } = jobData;
  const workdir = join(WORK_DIR, scanId);
  let zipPath: string | null = null;
  // Set once the row is read; the object outlives the try block, so its key has
  // to as well or `finally` cannot remove it.
  let storedArchiveKey: string | null = null;
  // Set before throwing a retryable failure. `finally` must NOT delete the
  // archive or slices in that case: the next attempt is supposed to read them.
  let preserveForRetry = false;

  // Every event goes straight to Convex — that single write is both the live
  // feed (the client polls for new rows) and the permanent transcript. There is
  // no second transport to keep in sync.
  //
  // Inserts are chained rather than fired off in parallel: a burst of
  // concurrent writes buys nothing here, and chaining preserves the
  // transcript's order. Because a fire-and-forget write is invisible to
  // `await`, `flushEvents()` is what lets the pipeline wait for the transcript
  // before it flips the scan's status or returns. Without that, the last events
  // are lost whenever the function is frozen as soon as the work is done.
  let pendingEvents: Promise<unknown> = Promise.resolve();

  // Wall cost of each executed transcript insert, tagged by event kind. The
  // field report below folds this into its meta, so a slow-write phase shows
  // up as data in the run's own transcript instead of staying invisible.
  // (2026-10-30: the drawn-confirm loop measured ~2.4 s per insert against a
  // co-located database — a cost event timestamps alone could not explain.)
  const writeTimings: Array<{ ms: number; kind: string }> = [];
  // Transcript writes that failed: counted here and surfaced at the flush
  // points, so a run cannot lose its final lines silently — a lost write
  // looks identical to a clean stop until someone counts it.
  let lostWriteCount = 0;

  const emit: EmitFn = (agent, level, message, meta) => {
    const kind = typeof meta?.kind === "string" ? meta.kind : "plain";
    pendingEvents = pendingEvents
      .then(async () => {
        const t0 = Date.now();
        await data.events.emit(scanId, agent, level, message, meta);
        writeTimings.push({ ms: Date.now() - t0, kind });
      })
      .catch(() => {
        lostWriteCount += 1;
      });
  };

  /**
   * Resolve once every queued transcript write has been attempted, and
   * surface the ones that never landed.
   */
  const flushEvents = async () => {
    await pendingEvents;
    if (lostWriteCount) {
      console.warn(`[scan ${scanId}] ${lostWriteCount} transcript write(s) lost`);
      lostWriteCount = 0;
    }
    return writeTimings.length;
  };

  try {
    const scan = await data.scans.get(scanId);
    if (!scan) throw new UserSafeError("scan row not found");
    storedArchiveKey = scan.archiveKey;
    // A chunked upload has no row copy and no single blob: its slices ARE the
    // storage of record. The finalize request never reads them; this process
    // assembles and validates them below. Anything with none of the three
    // shapes has nothing to scan.
    let sliceArchive: Uint8Array | null = preloadedArchive ?? null;
    // Chunked uploads are assembled HERE, not in the request that finalized
    // them. The request only commits the queued row; a worker then streams
    // slices to disk one at a time. A 500 MB archive never has to fit in the
    // web function's memory or its 300-second invocation window.
    let sliceNative = false;
    if (
      !preloadedPath &&
      !sliceArchive &&
      scan.sourceKind !== "url" &&
      !scan.archiveKey &&
      !scan.archiveStorageId
    ) {
      const sliceRows = await data.chunks.listWithUrls(scanId);
      if (!sliceRows.length) throw new UserSafeError("scan has no uploaded archive to scan");
      if (sliceRows.some((c, i) => c.seq !== i)) {
        throw new UserSafeError("uploaded pieces are missing — start the scan again");
      }
      if (sliceRows.some((c) => !c.url)) {
        throw new UserSafeError("uploaded pieces expired — start the scan again");
      }
      await mkdir(WORK_DIR, { recursive: true });
      const assembled = join(WORK_DIR, `${scanId}-${randomUUID()}.zip`);
      // Register the path before assembly: `finally` must remove even a
      // partial file when assembly fails before returning.
      zipPath = assembled;
      await assembleSlices(scanId, sliceRows, assembled, signal);
      sliceNative = true;
    }

    await data.scans.updateStatus(scanId, { status: "running", startedAt: new Date() });
    emit("SYSTEM", "info", `Scan of ${scan.sourceName} started`, {
      // The live scan graph reads its root node from here: the row already
      // exists at the moment the root is due, so no second transport and no
      // extra row — meta on the transcript line the node was born at.
      kind: "graph-root",
      name: scan.sourceName,
      remote: scan.sourceKind === "url",
    });

    // Remote-target scan (sourceKind "url"): the user pasted a public URL and
    // the AI attack loop probes it directly. There is no archive to extract —
    // the scanners still run over a stub dir (they return nothing useful, but
    // keep one code path) — and the analyst gets the URL to attack.
    let remoteTarget: string | null = null;
    if (scan.sourceKind === "url") {
      const target = validateTargetUrl(scan.sourceName); // stored scheme://host
      const up = await probePublicTarget(target);
      if (!up) throw new UserSafeError("Target did not answer — is the URL public and up?");
      remoteTarget = target.toString();
      emit("RT-01", "success", `Remote target is up: ${target.host} — attack loop will probe it`);
    }

    // 1. Materialise the archive the web service stored — three sources, in
    // priority order: a chunked upload's slice rows (assembled here, having
    // never existed as a separate blob), object storage for bucket-installed
    // scans, or Convex storage for single-body posts. Same bytes from this
    // point on; only the source differs.
    let bufferArchive: Uint8Array | null = null;
    if (preloadedPath) {
      // Ingestion streamed the assembled archive to disk and validated it
      // there; scanning reads it from that path, so the upload never has to
      // exist in memory whole.
      zipPath = preloadedPath;
    } else if (!sliceNative) {
      let storedArchive: Uint8Array | null = null;
      if (!sliceArchive && scan.archiveStorageId) {
        const url = await data.scans.archiveUrl(scanId);
        if (!url) throw new UserSafeError("the uploaded archive is no longer available — start the scan again");
        const res = await fetch(url);
        if (!res.ok) throw new UserSafeError(`the uploaded archive could not be read (${res.status})`);
        storedArchive = new Uint8Array(await res.arrayBuffer());
      }
      bufferArchive =
        sliceArchive ??
        storedArchive ??
        (scan.archiveKey ? await getArchive(scan.archiveKey) : new Uint8Array(0));
      await mkdir(WORK_DIR, { recursive: true });
      zipPath = join(WORK_DIR, `${scanId}.zip`);
      await writeFile(zipPath, Buffer.from(bufferArchive));
    }

    // 2. Extract (zip-slip and decompression-bomb hardened). Skipped for URL
    // scans: there is no code to unpack.
    if (scan.sourceKind === "url") {
      emit("SCANNER", "info", "Remote target scan — skipping archive extraction and static scanners");
    } else {
      if (!zipPath) throw new UserSafeError("the uploaded archive is missing — start the scan again");
      const { files, skippedFiles, skippedBytes } = await extractZip(zipPath, workdir, signal);
      emit(
        "SCANNER",
        "info",
        skippedFiles > 0
          ? `Extracted ${files} scannable file(s) — skipped ${skippedFiles} binary/generated file(s) (${formatMb(skippedBytes)})`
          : `Extracted ${files} files`
      );
    }

    // 3. Repo map (empty for URL scans; the analyst's file tools find nothing,
    // which is correct — there are no files, only a running host).
    const repoMap = await buildRepoMap(workdir);
    if (repoMap.fileCount === 0 && scan.sourceKind !== "url") {
      throw new UserSafeError("no files found after extraction — is this a valid project archive?");
    }
    emit(
      "SYSTEM",
      "info",
      `Repo mapped: ${repoMap.fileCount} files · ${repoMap.languages.join(", ") || "unknown languages"}${repoMap.frameworks.length ? ` · ${repoMap.frameworks.join(", ")}` : ""}`,
      // The graph's file ring. The wire copy is capped so a mono-repo cannot
      // push megabytes into one event row; `total` is the honest count and
      // the graph reports the cap when it truncates.
      {
        kind: "graph-files",
        files: repoMap.files.slice(0, GRAPH_FILE_CAP).map((f) => ({ path: f.path, ext: f.ext })),
        total: repoMap.fileCount,
        truncated: repoMap.fileCount > GRAPH_FILE_CAP,
      }
    );

    // 3.5 Presence audit (SEO / AEO / brand). Runs beside the security work,
    // never blocks it: its own try/catch keeps a presence hiccup from
    // touching the scan's verdict, and the results ride in scan.stats — the
    // report reads them like it reads the panel list.
    emit("PRESENCE", "info", "Presence audit: SEO, AI-answer visibility, brand signals");
    let presence: { applicable: boolean; skipReason?: string; recommendations: PresenceRecommendation[] };
    try {
      presence = await runPresenceAudit(
        workdir,
        repoMap.files.map((f) => f.path)
      );
      if (!presence.applicable) {
        emit("PRESENCE", "info", `Presence audit skipped — ${presence.skipReason ?? "not a web project"}`);
      } else if (presence.recommendations.length === 0) {
        emit("PRESENCE", "success", "Presence audit clean: no SEO, AEO or brand gaps found");
      } else {
        const high = presence.recommendations.filter((r) => r.impact === "high").length;
        emit(
          "PRESENCE",
          "success",
          `Presence audit done: ${presence.recommendations.length} recommendation(s)${high ? `, ${high} high-impact` : ""}`,
          // The graph's visibility arm: the audit's output rides the same event
          // the transcript line lands on, so the visibility checks draw onto
          // the map the moment the audit finishes — beside the security work,
          // not after it.
          {
            kind: "graph-presence",
            recommendations: presence.recommendations.slice(0, GRAPH_PRESENCE_CAP).map((r) => ({
              id: r.id,
              category: r.category,
              impact: r.impact,
              title: r.title,
              whatIsWrong: r.whatIsWrong,
              whyItMatters: r.whyItMatters,
              howToFix: r.howToFix,
              evidence: r.evidence,
              targetPath: r.targetPath,
            })),
            total: presence.recommendations.length,
          }
        );
      }
    } catch (err) {
      // A presence hiccup must not touch the scan's verdict, and its raw
      // failure text belongs to the operator log, not the user transcript.
      console.warn(`[scan ${scanId}] presence audit failed (non-fatal)`, err);
      presence = { applicable: true, recommendations: [] };
      emit("PRESENCE", "warn", "Presence audit failed (non-fatal) — continuing without it");
    }

    // 4. Deterministic pass
    emit("SCANNER", "info", "Deterministic pass starting: secrets, SAST, dependency advisories");
    const scanRes = await runDeterministicScanners(workdir, signal);
    // Which optional binary scanner is missing is plumbing, not attack work:
    // the operator gets the individual lines, the transcript gets one honest
    // coverage sentence. The alternative — a transcript that opens with two
    // warnings about tools the user has never heard of — reads as breakage
    // before the scan has even started.
    const skipped = scanRes.warnings.filter((w) => w.includes("unavailable, skipped"));
    for (const w of scanRes.warnings) {
      if (w.includes("unavailable, skipped")) console.info(`[scan ${scanId}] ${w}`);
      else emit("SCANNER", "warn", w);
    }
    if (skipped.length > 0) {
      const names = skipped.map((w) => w.split(":")[0]).join(", ");
      emit(
        "SCANNER",
        "info",
        `${names} ${skipped.length === 1 ? "is" : "are"} not available in this environment — the built-in scanners cover those checks`
      );
    }
    // Every scanner candidate, straight from scanner output — unverified
    // by design, so the graph draws them in its candidate styling until a
    // surviving final finding confirms them. One row carries all of them;
    // the graph staggers the reveal client-side, the data itself is real.
    //
    // Candidate identity is `tool|cwe|path|line` — two raw hits from the same
    // rule on the same line collide on it, and a collision reaches React as
    // two children with the same key. Suffix repeats so each keeps a node.
    const scannedIds = new Map<string, number>();
    const scannerCandidates = scanRes.raw.slice(0, GRAPH_CANDIDATE_CAP).map((r) => {
      const base = `${r.tool}|${r.cwe ?? r.ruleId}|${r.path ?? "-"}|${r.startLine ?? "-"}`;
      const at = scannedIds.get(base) ?? 0;
      scannedIds.set(base, at + 1);
      return {
        id: at === 0 ? base : `${base}|#${at}`,
        title: r.title,
        severity: r.severity,
        path: r.path ?? null,
        lines: r.startLine != null ? `${r.startLine}` : null,
        confidence: r.confidence ?? null,
        tool: r.tool,
      };
    });
    emit(
      "SCANNER",
      "success",
      `Deterministic pass done: ${scanRes.raw.length} raw finding(s) via ${scanRes.toolsUsed.join(", ") || "no tools"}`,
      {
        kind: "graph-scanners",
        tools: scanRes.toolsUsed,
        candidates: scannerCandidates,
        total: scanRes.raw.length,
        truncated: scanRes.raw.length > GRAPH_CANDIDATE_CAP,
      }
    );

    // 4.4 OWASP ZAP against a public target. Unlike the archive path, a URL
    // scan has a target ZAP can reach directly, so this is real DAST rather
    // than an in-process approximation. Opt-in by setting ZAP_BASE_URL; the
    // adapter handles an unreachable daemon as a named warning, never a clean
    // result. Active scanning is separately gated by ZAP_ACTIVE_SCAN=1.
    if (remoteTarget && process.env.ZAP_BASE_URL?.trim()) {
      emit("RT-01", "info", "OWASP ZAP: probing the live target");
      try {
        const zap = await runZapScan(remoteTarget, signal);
        if (zap) {
          for (const warning of zap.warnings) emit("RT-01", "warn", warning);
          if (zap.raw.length > 0) {
            emit("RT-01", "error", `OWASP ZAP found ${zap.raw.length} live issue(s)`);
            scanRes.raw.push(...zap.raw);
            scanRes.toolsUsed.push("zap");
          } else {
            emit("RT-01", "success", "OWASP ZAP done: no alerts on the live target");
          }
        }
      } catch (err) {
        console.warn(`[scan ${scanId}] OWASP ZAP failed (non-fatal)`, err);
        emit("RT-01", "warn", "OWASP ZAP could not run — continuing with the other checks");
      }
    }

    // 4.5 Live DAST pass (opt-in): boot the app, attack it with Nuclei.
    // With DAST_SANDBOX_URL set, the pass runs on the disposable sandbox worker
    // (sandbox/README.md) and the original archive is what gets booted there;
    // without one, bootLiveTarget's guard refuses in production.
    if (process.env.ENABLE_LIVE_DAST === "1") {
      emit("RT-01", "info", "Live DAST: booting your app and attacking the running instance");
      try {
        // DAST is opt-in and sandbox-hosted, so reading the archive back for
        // it is an edge case; the normal path keeps it on disk.
        if (!zipPath) throw new UserSafeError("the uploaded archive is missing — start the scan again");
        const dastArchive = bufferArchive ?? new Uint8Array(await readFile(zipPath));
        const dast = await runLiveDast(
          workdir,
          signal,
          dastArchive.byteLength > 0 ? dastArchive : undefined
        );
        if (dast) {
          for (const w of dast.warnings) emit("RT-01", "warn", w);
          if (dast.raw.length > 0) {
            emit("RT-01", "error", `Live attacks landed: ${dast.raw.length} confirmed exploit(s) against the running app`);
            scanRes.raw.push(...dast.raw);
            scanRes.toolsUsed.push("nuclei");
          } else {
            emit("RT-01", "success", "Live DAST done: no exploitable hits from the template pack");
          }
        } else {
          emit("RT-01", "info", "App not bootable in sandbox — static analysis only");
        }
      } catch (err) {
        console.warn(`[scan ${scanId}] live DAST failed (non-fatal)`, err);
        emit("RT-01", "warn", "Live DAST could not run — continuing with static analysis");
      }
    }

    // 5. Analyst (buddy-agent pentest loop, RT/BT/Judge pipeline, or offline heuristics)
    //
    // The AI phase gets a bounded slice of this function's lifetime. Without a
    // deadline, one slow free model turns the platform's function cap into a
    // scan that never finishes: the invocation is killed, the row stays
    // "running"
    // forever, the user's trial is burned, and nothing is reported. With one,
    // whatever the models produced in time still counts, and the scan
    // finalizes on the deterministic findings instead of hanging.
    const analyst = createAnalystFromEnv();
    // Remote-target scans get a longer deadline: there is no deterministic pass
    // to fall back on (a URL has no source to scan), so the attack loop IS the
    // report — and a live host needs more turns than a short deadline allowed.
    // The platform cap on the API route (maxDuration) is the outer bound; keep
    // that one higher than this or the invocation dies before the deadline
    // fires.
    //
    // 90s, not 45s: measured on prod the enumeration alone consumed 43 of the
    // shared 45s, and the run died at the verify step with "hit its time
    // budget" having confirmed nothing. The analyst now RESERVES per-phase
    // windows out of this number (see buddy-agent), so the budget is a total
    // that must fit three phases, not a phase one lottery — and the reserve
    // math needs room outside it for a judge pass. 90s + extraction + writes
    // still sits far under the route's 300s maxDuration.
    //
    // 2026-10-30: the environment that defeated this default three times over
    // is gone (ANALYST_MODE forcing the unfenced pipeline analyst for 41 days,
    // AI_TIMEOUT_MS from the 40s era, and a 45s AI_BUDGET_MS debug pin). Prod
    // now resolves to buddy mode and the numbers below rule again.
    const aiBudgetMs = Number(
      remoteTarget
        ? (process.env.AI_BUDGET_URL_MS ?? 110_000)
        : (process.env.AI_BUDGET_MS ?? 90_000)
    );
    const aiSignal = AbortSignal.any(
      [signal, AbortSignal.timeout(aiBudgetMs)].filter(
        (s): s is AbortSignal => s !== undefined
      )
    );
    const analystCtx: AnalystContext = {
      repoPath: workdir,
      repoMap,
      ...(remoteTarget ? { targetUrl: remoteTarget } : {}),
      deterministicFindings: scanRes.raw,
      // Analyst events flagged `internal` are model plumbing — retries,
      // fallbacks, schema repairs, per-member panel failures. They go to the
      // operator log, never to the user transcript: filtering here (rather
      // than in the UI) covers the live stream and the replayed transcript
      // with one rule, because both read the same rows.
      emit: (e: AnalystEvent) => {
        if (e.internal) console.info(`[scan ${scanId}] ${e.agent}: ${e.message}`);
        else emit(e.agent, e.level, e.message, e.meta);
      },
      signal: aiSignal,
      // The same number behind `signal`, so the analyst can reserve per-phase
      // windows instead of the first phase consuming the whole deadline.
      budgetMs: aiBudgetMs,
    };
    emit("SYSTEM", "info", `Analyst starting: ${analyst.analystName}`, {
      kind: "graph-analyst",
      analyst: analyst.analystName,
    });
    let analystRes: AnalystResult;
    try {
      analystRes = await analyst.analyze(analystCtx);
    } catch (err) {
      const isAbort =
        err instanceof Error &&
        (err.name === "AbortError" ||
          err.name === "TimeoutError" ||
          /abort/i.test(err.message));
      // An explicit user cancellation has nothing to report on and still fails
      // the scan loudly. Everything else the AI phase can throw — a deadline
      // abort, the provider rate-limiting every model in the chain, a pool
      // outage — must not destroy the deterministic findings: the user's trial
      // was already spent, so the scan finalizes with those and an honest
      // transcript line instead of a dead scan.
      if (signal?.aborted) {
        throw err;
      }
      const message = err instanceof Error ? err.message : String(err);
      // The diagnosis (which model, which status, which timeout) belongs to the
      // operator log. The transcript line states the consequence and nothing
      // else — "every model in the chain failed. Tried a/b, c/d, e/f." is a
      // config dump the user can neither parse nor act on.
      console.warn(`[scan ${scanId}] AI phase failed: ${message}`);
      if (isAbort && aiSignal.aborted) {
        emit(
          "SYSTEM",
          "warn",
          `The AI review hit its time budget — finalizing with the scanner findings plus whatever the models confirmed in time`
        );
      } else {
        emit(
          "SYSTEM",
          "warn",
          `The AI review could not be completed this run — finalizing with the deterministic scanner findings`
        );
      }
      analystRes = {
        findings: [],
        verdictSummary: "",
        analystName: `${analyst.analystName}${isAbort && aiSignal.aborted ? " (deadline)" : " (unavailable)"}`,
      };
    }

    // 6. Consolidate, then make every finding readable. The plain-English layer
    // runs here rather than in the analyst so findings from the deterministic
    // scanners get the same treatment as the AI's — the report cannot contain a
    // row that is only a CWE and a file path.
    const finalFindings = dedupeFindings(
      consolidateFindings(scanRes.raw.map(normalizeRaw), analystRes.findings)
    ).map((f) => enrichFinding(f));
    const score = riskScore(finalFindings);

    // When the AI phase did not run at all, a bare "0 findings" verdict would
    // read as a clean bill of health from a review that never happened. Wrap
    // the honest-fallback copy around the deterministic result instead — this
    // is the same "lower bound, not a verdict" stance the offline analyst uses.
    const aiRan = !/\((deadline|unavailable)\)$/.test(analystRes.analystName);
    const verdict =
      analystRes.verdictSummary?.trim() ||
      (!aiRan && finalFindings.length === 0
        ? "The automated attack review could not run to completion, and the deterministic scanners found no exploitable issues. That is not a clean bill of health — run the scan again to get the full AI review."
        : heuristicVerdict(finalFindings, score));

    const graphFindings = sizeCappedFindings(finalFindings);

    // The discovery map told at discovery speed: every confirmed finding rides
    // its own event row, spaced a beat apart so the graph draws one connector
    // per vulnerability, in order, while the reader watches. The stagger is
    // bounded (never more than ~12 s of tail total) so slow scans are
    // unaffected; the aggregate event below stays as the replay backstop, and
    // the client dedupes the two by id.
    const staggerMs = Math.min(700, Math.max(120, Math.round(12_000 / Math.max(graphFindings.findings.length, 1))));
    // Arrivals are paced; writes are not awaited per item. Awaiting each
    // insert serialized the drawn stream behind the slowest write in the run
    // — 19 findings once paid sleep + full insert per step (~58 s of tail
    // seen on 2026-10-30) against the ~12 s bound this stagger computes. The
    // chain preserves insertion order on its own, and the one-by-one events
    // stay cumulative with the aggregate replay backstop below.
    for (const f of graphFindings.findings) {
      emit("SYSTEM", "success", `Confirmed: ${f.title}${f.path ? ` — ${f.path}` : ""}`, {
        kind: "graph-finding",
        finding: f,
      });
      if (staggerMs > 0) await sleep(staggerMs);
    }

    // Fold the collected insert timings into per-kind summaries and ride
    // them on the aggregate event's meta: `parseGraphMeta` ignores unknown
    // keys, the client dedupes by finding id, and the next scan's timeline
    // can answer "why does the drawing lag" with its own pacing data.
    const writeTotals: Record<string, { n: number; total: number; max: number }> = {};
    for (const t of writeTimings) {
      const s = writeTotals[t.kind] ?? { n: 0, total: 0, max: 0 };
      writeTotals[t.kind] = { n: s.n + 1, total: s.total + t.ms, max: Math.max(s.max, t.ms) };
    }
    const writeMs: Record<string, { n: number; mean: number; max: number }> = {};
    for (const [k, s] of Object.entries(writeTotals)) {
      writeMs[k] = { n: s.n, mean: Math.round(s.total / Math.max(s.n, 1)), max: s.max };
    }
    emit(
      "SYSTEM",
      "info",
      `Field report: ${graphFindings.total} issue(s) confirmed near the end of the review`,
      {
        kind: "graph-findings",
        findings: graphFindings.findings,
        total: graphFindings.total,
        truncated: graphFindings.total > graphFindings.findings.length,
        writeMs,
      }
    );
    // Let the transcript catch up first: the same backend is about to take the
    // findings write.
    await flushEvents();

    // Two mutations where Postgres had one transaction. Each is atomic on its
    // own (replaceAll swaps the whole finding set in a single mutation); a
    // crash between them leaves the scan reporting its findings as still
    // running, which the reaper turns into "failed" — the honest outcome.
    await data.findings.replaceAll(
      scanId,
      finalFindings.map((f) => ({
        severity: f.severity,
        title: f.title,
        whatIsWrong: f.whatIsWrong ?? null,
        whyItMatters: f.whyItMatters ?? null,
        howToFix: f.howToFix ?? null,
        attackType: f.attackType ?? null,
        cwe: f.cwe ?? null,
        path: f.path ?? null,
        lines: f.lines ?? null,
        source: f.source,
        confidence: f.confidence ?? null,
        reasoning: f.reasoning ?? null,
        exploitPath: f.exploitPath ?? null,
        remediation: f.remediation ?? null,
        dedupeKey: f.dedupeKey,
        // Which models independently reported this. Dropped silently until
        // these columns existed, which made the panel's whole point —
        // cross-model agreement — invisible in the report it produced.
        models: f.models ?? [],
        corroboration: f.corroboration ?? null,
      }))
    );
    await data.scans.updateStatus(scanId, {
      status: "done",
      riskScore: score,
      verdictSummary: verdict,
      stats: {
        files: repoMap.fileCount,
        languages: repoMap.languages,
        frameworks: repoMap.frameworks,
        toolsUsed: scanRes.toolsUsed,
        analyst: analystRes.analystName,
        findingCount: finalFindings.length,
        // The denominator for the agreement count shown on each finding.
        // Stored, not inferred: deriving it by parsing the analyst name
        // would break the moment that format changed.
        panel: analystRes.panel ?? [],
        panelSize: analystRes.panel?.length ?? 0,
        presence,
      },
      finishedAt: new Date(),
    });
    trackFunnel("scan_completed", {
      ownerId: scan.ownerId,
      props: { kind: scan.sourceKind, findings: finalFindings.length },
    });

    emit("JUDGE", "success", `Verdict ready — risk score ${score}/100, ${finalFindings.length} finding(s)`);
  } catch (err) {
    // A mutation can commit and still reject on a lost response. If the
    // report is already done, do not overwrite it with a retry/failure: the
    // findings are committed and `finally` will reclaim the input bytes.
    const settled = await data.scans.get(scanId).catch(() => null);
    if (settled?.status === "done") return;

    // The transcript and the scan's error field are user surfaces: they get
    // the authored, user-safe line (or the canned one), and never raw
    // err.message text, which can carry server paths, signed storage URLs and
    // stack fragments from the dependencies underneath this run. The full
    // diagnosis stays in the operator console.
    const detail = err instanceof Error ? err.message : String(err);
    const attempt = options.attempt ?? 1;
    const maxAttempts = Math.max(1, options.maxAttempts ?? 1);
    const aborted = signal?.aborted === true;
    const retryable = attempt < maxAttempts && isRetryableScanError(err);

    // A retryable failure (or a worker shutdown/lease loss) must leave the
    // archive and slice rows alive. The queue owns the next attempt; deleting
    // the bytes here is what made retries impossible in the old after() path.
    if (aborted || retryable) {
      preserveForRetry = true;
      console.error(
        `[scan ${scanId}] ${aborted ? "aborted" : "temporary failure"} (attempt ${attempt}/${maxAttempts}):`,
        detail
      );
      if (!aborted) {
        const safe = userSafeFailureLine(err);
        emit("SYSTEM", "warn", `Temporary failure: ${safe} — retrying automatically`);
        await flushEvents();
        await data.scans
          .updateStatus(scanId, {
            status: "queued",
            error: "Scan hit a temporary problem — retrying automatically.",
            startedAt: null,
            finishedAt: null,
          })
          .catch((dbErr) => console.error("[scan] failed to requeue", dbErr));
      }
      throw err;
    }

    console.error(`[scan ${scanId}] failed:`, detail);
    const safe = userSafeFailureLine(err);
    emit("SYSTEM", "error", `Scan failed: ${safe}`);
    // Persist the failure line before recording it as the scan's status, so a
    // client reading the transcript sees why it stopped.
    await flushEvents();
    await data.scans
      .updateStatus(scanId, {
        status: "failed",
        error: safe.slice(0, 500),
        finishedAt: new Date(),
      })
      .catch((dbErr) => console.error("[scan] failed to record failure", dbErr));
  } finally {
    // Last chance to persist the closing events: nothing awaits `emit`, so
    // without this the final transcript lines are routinely lost.
    await flushEvents();
    // The uploaded code is only needed while the scan runs, and keeping a copy
    // of someone's source (and its secrets) past that point is a liability.
    if (zipPath) await rm(zipPath, { force: true }).catch(() => {});
    await rm(workdir, { recursive: true, force: true }).catch(() => {});
    if (!preserveForRetry) {
      // Same for the stored copy: object first, then the pointer to it, so a
      // failed delete never leaves the row claiming an object that is gone.
      let objectGone = true;
      if (storedArchiveKey) {
        objectGone = await deleteArchive(storedArchiveKey)
          .then(() => true)
          .catch((err) => {
            console.error(`[scan ${scanId}] could not delete archive`, err);
            return false;
          });
      }
      // Keep the pointer when the object delete failed; the archive sweep
      // can retry from it. Clearing it here would orphan paid storage.
      if (objectGone) await data.scans.clearArchive(scanId).catch(() => {});
      // Slice-native scans: their slice rows are this run's disposable
      // footprint as well — collected here with the rest, on success and on
      // failure. Free no-ops for single-body and remote scans (no slice rows).
      await data.chunks.removeByScan(scanId).catch(() => {});
      // This run has reached a terminal state (the write above already ran
      // inside try/catch). Any earlier *terminated* run of the same project is a
      // stacked duplicate of it — replaced, so the rail lists the project once.
      // A sibling run still in flight is not terminal, so the sweep cannot
      // delete a live map mid-write; and only runs older than this one die,
      // never the newer run.
      const finished = await data.scans.get(scanId).catch(() => null);
      if (finished) {
        await purgeSupersededRuns({
          id: scanId,
          ownerId: finished.ownerId,
          sourceName: finished.sourceName,
          createdAt: finished.createdAt,
        }).catch((err) =>
          console.error(`[scan ${scanId}] supersede sweep failed:`, err)
        );
      }
    }
  }
}

/**
 * Graph wire caps. The live graph draws a bounded number of nodes; a
 * 4,000-file mono-repo would otherwise push megabytes of JSON into one event
 * row. `total` travels alongside every capped list so the client can be
 * honest about the truncation instead of drawing a lie.
 */
const GRAPH_FILE_CAP = 240;
const GRAPH_CANDIDATE_CAP = 60;
const GRAPH_FINDING_CAP = 60;
const GRAPH_PRESENCE_CAP = 30;

/**
 * The final-findings echo the graph consumes. Everything a finding node's
 * detail header needs (including the exact source position) rides the same
 * row the transcript writes, so the popover's data and the report's data are
 * literally the same object cast twice.
 */
interface GraphFindingWire {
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
  exploitPath: string | null;
  models: string[] | null;
  corroboration: number | null;
}

function sizeCappedFindings(findings: Finding[]): { findings: GraphFindingWire[]; total: number } {
  return {
    findings: findings.slice(0, GRAPH_FINDING_CAP).map((f): GraphFindingWire => ({
      id: f.dedupeKey,
      title: f.title,
      severity: f.severity,
      path: f.path ?? null,
      lines: f.lines ?? null,
      confidence: f.confidence ?? null,
      whatIsWrong: f.whatIsWrong ?? null,
      whyItMatters: f.whyItMatters ?? null,
      howToFix: f.howToFix ?? null,
      attackType: f.attackType ?? null,
      cwe: f.cwe ?? null,
      exploitPath: f.exploitPath ?? null,
      models: f.models ?? null,
      corroboration: f.corroboration ?? null,
    })),
    total: findings.length,
  };
}

/** Beat between per-finding graph events, keeping exactly one sleep helper. */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

type SliceRef = { seq: number; size: number; url: string | null };

/**
 * Assemble a chunked upload on disk with bounded memory and full validation.
 *
 * The web request no longer downloads 500 MB only to hand the bytes to a
 * pipeline that may be killed at 300 seconds. This runs in the worker, six
 * slices in flight (about 21 MB peak), and applies the same checks the
 * single-archive POST applies before extraction: contiguity, exact sizes,
 * overall ceiling, magic bytes, and central-directory preflight.
 */
async function assembleSlices(
  scanId: string,
  rows: SliceRef[],
  destination: string,
  signal?: AbortSignal
): Promise<void> {
  const out = createWriteStream(destination);
  let finishErr: Error | null = null;
  const finished = new Promise<void>((resolve) => {
    out.once("finish", resolve);
    out.once("error", (err) => {
      finishErr = err;
      resolve();
    });
  });
  let received = 0;
  try {
    const WINDOW = 6;
    for (let start = 0; start < rows.length; start += WINDOW) {
      if (signal?.aborted) {
        throw Object.assign(new TransientScanError("scan aborted"), { name: "AbortError" });
      }
      const group = rows.slice(start, start + WINDOW);
      const parts = await Promise.all(
        group.map(async (c) => {
          if (!c.url) throw new UserSafeError("uploaded pieces expired — start the scan again");
          const res = await fetch(c.url, { signal });
          if (!res.ok) {
            // 4xx means the storage grant is gone; a retry cannot bring it
            // back. 5xx is transient and should use the queue's retry budget.
            if (res.status >= 400 && res.status < 500) {
              throw new UserSafeError("uploaded pieces expired — start the scan again");
            }
            throw new TransientScanError(`slice ${c.seq} could not be read (${res.status})`);
          }
          const part = Buffer.from(await res.arrayBuffer());
          if (part.byteLength !== c.size) {
            throw new TransientScanError(`slice ${c.seq} size mismatch`);
          }
          return part;
        })
      );
      for (const part of parts) {
        received += part.byteLength;
        if (received > MAX_ARCHIVE_BYTES) {
          throw new UnsafeArchiveError(`Archive too large (max ${formatMb(MAX_ARCHIVE_BYTES)}).`);
        }
        await streamPipeline(Readable.from(part), out, { end: false });
      }
    }
    out.end();
    await finished;
    if (finishErr) throw finishErr;
  } catch (err) {
    out.destroy();
    await rm(destination, { force: true }).catch(() => {});
    throw err;
  }

  const info = await stat(destination);
  if (info.size > MAX_ARCHIVE_BYTES) {
    await rm(destination, { force: true }).catch(() => {});
    throw new UnsafeArchiveError(`Archive too large (max ${formatMb(MAX_ARCHIVE_BYTES)}).`);
  }
  if (info.size < 22) {
    await rm(destination, { force: true }).catch(() => {});
    throw new UnsafeArchiveError("That archive looks empty.");
  }

  const head = Buffer.alloc(4);
  const fh = await open(destination, "r");
  try {
    await fh.read(head, 0, 4, 0);
  } finally {
    await fh.close();
  }
  if (head[0] !== 0x50 || head[1] !== 0x4b) {
    await rm(destination, { force: true }).catch(() => {});
    throw new UnsafeArchiveError("That file is not a valid .zip archive.");
  }
  try {
    const preflight = await preflightZipFile(destination);
    if (preflight.entries === 0) {
      await rm(destination, { force: true }).catch(() => {});
      throw new UnsafeArchiveError(
        "No scannable source files found — that archive is all assets, dependencies or build output."
      );
    }
  } catch (err) {
    await rm(destination, { force: true }).catch(() => {});
    if (err instanceof UnsafeArchiveError) throw err;
    throw new UnsafeArchiveError("That file is not a valid .zip archive.");
  }
  console.info(`[scan ${scanId}] assembled ${rows.length} slice(s), ${formatMb(info.size)}`);
}

function dedupeFindings(fs: Finding[]): Finding[] {
  const seen = new Set<string>();
  const out: Finding[] = [];
  for (const f of fs) {
    if (seen.has(f.dedupeKey)) continue;
    seen.add(f.dedupeKey);
    out.push(f);
  }
  return out;
}
