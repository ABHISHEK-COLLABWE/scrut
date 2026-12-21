import { statfs } from "node:fs/promises";
import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { createScan, scanListTag } from "@/lib/scans";
import { ArchiveStoreError } from "@/lib/archive-store";
import { dispatchInlineScan } from "@/lib/scan-dispatch";
import {
  PAYWALL_ENABLED,
  monthlyLimitBody,
  trialDailyLimitBody,
} from "@/lib/trials";
import {
  getOwnerId,
  ensureUser,
  refreshUserProfile,
  getScanAccess,
} from "@/lib/auth";
import { buildZip, shouldSkipPath, safeEntryPath, topFolderName, ZipError } from "@/lib/zip";
import { preflightZip, UnsafeArchiveError } from "@/lib/pipeline/extract";
import { clientIp, rateLimit, tooMany } from "@/lib/rate-limit";
import { queueBusyResponse, queueIsFull } from "@/lib/queue";
import { trackFunnel } from "@/lib/funnel";
import {
  arcjetContentGuard,
  arcjetGuard,
  arcjetUserGuard,
  PROMPT_ANALYSIS_LIMIT,
  URL_SCAN_TOKEN_COST,
} from "@/lib/arcjet";
import { effectiveUploadMb } from "@/lib/upload-limit";
import { assertPublicHost, validateTargetUrl } from "@/lib/url-target";

export const runtime = "nodejs";
// The route only accepts and enqueues; the standalone worker owns the scan.
// 300s is the upload ceiling, not a scan budget. Keeping the function short is
// the point: a deploy or a platform recycle must not kill a running scan.
export const maxDuration = 300;

// Serverless request bodies are capped well below what a generous upload would
// need, so the default is deliberately small. The effective limit is the lower
// of the configured cap and the platform's body ceiling: on Vercel a body over
// ~4.5 MB is killed before this handler runs, so accepting it would trade the
// honest 413 for a transport failure the client cannot read.
const MAX_UPLOAD_MB = effectiveUploadMb(
  process.env.MAX_UPLOAD_MB ? Number(process.env.MAX_UPLOAD_MB) : undefined,
  Boolean(process.env.VERCEL)
);
const MAX_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
const ZIP_MAGIC = [0x50, 0x4b]; // "PK"

function badRequest(message: string, status = 400) {
  return NextResponse.json({ error: message, message }, { status });
}

/**
 * Is there room on this machine for the scan's working copy?
 *
 * The archive itself goes to object storage or Convex storage, never to this
 * filesystem. But the pipeline extracts it into a scratch directory on the
 * local disk, and on a dev box that disk is the one the extraction can fill.
 * On Vercel the check would be reading the function's own read-only task
 * volume (`process.cwd()` on the deployment bundle) — a volume with
 * intrinsically little free space and NO relation to the backend or the
 * bucket, so every small upload could 507 on a number measured where "the
 * scanner" has no disk at all. Measured live: the gate blocked small uploads
 * the backend had plenty of room for. On the serverless host the honest guard
 * is the createScan catch below (a rejected write answers NO_ROOM), so the
 * statfs pre-check stays a local dev guard only.
 *
 * Demand real headroom, not the archive size: extraction needs room for the
 * unpacked tree plus the zip. Under-filling is how a single upload takes the
 * machine down. Measured, never guessed, and a failed measurement means
 * "assume there is room" — a missing statfs must not block real uploads.
 * A configured bucket skips the concern, but the check is cheap and the
 * check is skipped nowhere else (locally), so it stays unconditional there.
 */
const STORAGE_HEADROOM = 64 * 1024 * 1024;

async function hasRoomFor(bytes: number): Promise<boolean> {
  // Serverless: the database is on another machine; its capacity is that
  // platform's plan quota, not this filesystem's clipboard of free bytes.
  if (process.env.VERCEL) return true;
  try {
    const { bavail, bsize } = await statfs(process.cwd());
    return Number(bavail) * Number(bsize) > bytes * 2 + STORAGE_HEADROOM;
  } catch {
    return true;
  }
}

const NO_ROOM =
  "The scanner has no disk space left for this archive. Try a smaller .zip, or try again shortly.";

/**
 * Accept a project and queue a real scan.
 *
 * Two shapes arrive here:
 *   - one `.zip` (field `file`) — passed through unchanged
 *   - many files with relative paths (field `files`, plus `paths`) — a pasted
 *     folder, which we zip server-side so the worker only has one code path
 *
 * The archive goes to object storage when a bucket is configured, and to Convex
 * storage otherwise — never on disk: the web and worker services do not share
 * a filesystem in production, and a scan that lost its input would fail
 * silently the moment they were split.
 */
export async function POST(req: Request) {
  // Edge rules first — a bot or an attack request never reaches the upload
  // path or burns one of the identity's 10 scans. Skipped (null) when no
  // ARCJET_KEY is configured.
  const blocked = await arcjetGuard(req);
  if (blocked) return blocked;

  const ownerId = await getOwnerId();
  if (!ownerId) {
    return badRequest("Sign in to start a scan.", 401);
  }

  // The Scan row carries a foreign key to User, so the mirror must exist
  // before the insert. Upserting here keeps the table self-filling: no
  // webhook. The Clerk profile sync waits for the response's tail (below) so
  // the upload is not gated on a Backend API round trip it does not need.
  await ensureUser();

  // Every scan costs CPU and (with an API key configured) real tokens. Cap per
  // user and per IP so one client cannot loop us into a bill.
  const ip = clientIp(req);
  const rl = rateLimit(`scan:${ownerId}:${ip}`, 10, 60 * 60 * 1000);
  if (!rl.ok) {
    return tooMany(rl.retryAfterSec, "Too many scans started from this network. Try again later.");
  }
  // Refuse before reading a body when the worker is already behind.
  if (await queueIsFull()) return queueBusyResponse();

  // Entitlement: Pro gets the monthly scan allowance; an active 7-day trial
  // gets 2 scans per UTC day; everyone else is locked and refused before any
  // upload bytes are read. Every scan type — repo archive, single file
  // (?kind=file) and live URL — shares that same allowance. Enforced
  // server-side: a client-side check is decoration, and a loop of POSTs would
  // bypass it. While PAYWALL_ENABLED is false this gate is skipped.
  const access = await getScanAccess(ownerId);
  if (!access.ok) {
    return NextResponse.json(access.body, { status: 402 });
  }
  // The check above is the cheap exit — it refuses before any upload bytes are
  // read. Admission itself is decided inside the insert: this gate rides the
  // create mutation, so parallel requests cannot all pass a separate count.
  const gate = PAYWALL_ENABLED
    ? { since: access.since, windowLimit: access.windowLimit }
    : null;

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    // req.formData() threw: the body exceeded the bodySizeLimit in
    // next.config.mjs (aligned to MAX_UPLOAD_MB above). The route handler's
    // own MAX_BYTES check would return a clean 413, but the body never
    // parsed. Use the declared content-length to tell a size rejection from
    // a genuinely malformed body.
    const declared = Number(req.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > MAX_BYTES) {
      return badRequest(`Archive too large (max ${MAX_UPLOAD_MB} MB).`, 413);
    }
    return badRequest("Could not read the upload. Try a smaller .zip file.");
  }

  const single = form.get("file");
  const many = form.getAll("files").filter((f): f is File => f instanceof File);
  const pastedUrl = form.get("url");
  const kind = String(form.get("kind") ?? "");

  // The IP window above cannot bound a single account (shared NAT/proxies),
  // so the durable per-account budget takes over here — after the shape is
  // known, because a live URL target drains it faster than an archive scan.
  const urlScan = !(single instanceof File) && many.length === 0 && Boolean(pastedUrl);
  const overBudget = await arcjetUserGuard(req, ownerId, {
    requested: urlScan ? URL_SCAN_TOKEN_COST : 1,
  });
  if (overBudget) return overBudget;

  // Remote-target scan: no archive, just a public URL the attack loop probes.
  // Validated here AND re-validated in the pipeline — a private address must
  // fail before a scan row is ever created, not only when the work starts.
  if (!(single instanceof File) && many.length === 0 && pastedUrl) {
    // Live URL scans are allowed during the trial and on Pro; both are already
    // checked by getScanAccess above, and the scan spends one allowance slot
    // through the same gate. Locked accounts never reach this branch.
    let target: URL;
    try {
      target = validateTargetUrl(String(pastedUrl));
      // The literal-host check above cannot see a public name that resolves
      // privately, so the address is resolved here too — and refused before
      // any row exists.
      await assertPublicHost(target.hostname);
    } catch (err) {
      return badRequest(err instanceof Error ? err.message : "That URL cannot be scanned.");
    }
    // Content observers on the target: a remote scan's model-visible text
    // starts with the URL itself (query strings sometimes carry keys too).
    // Before the row exists — an upload denied here burns no scan.
    const urlFlagged = await arcjetContentGuard(req, target.toString());
    if (urlFlagged) return urlFlagged;
    const sourceName = target.toString().slice(0, 200);
    const created = await createScan({
      ownerId,
      sourceName,
      sourceKind: "url",
      archive: new Uint8Array(0),
      gate,
    });
    if (!created.ok) {
      if (created.reason === "active_limit") {
        return tooMany(60, "A scan is already running for this account. Wait for it to finish.");
      }
      return NextResponse.json(
        access.trialActive ? trialDailyLimitBody() : monthlyLimitBody(),
        { status: 402 }
      );
    }
    const scan = created.scan;
    trackFunnel("scan_started", { ownerId, props: { kind: "url" } });
    // Local development may run the claimed job inline; production leaves it
    // for the worker. The profile refresh is cosmetic and never gates a scan.
    dispatchInlineScan(scan.id, () => revalidateTag(scanListTag(ownerId)));
    void refreshUserProfile().catch(() => {});
    return NextResponse.json({
      ok: true,
      scanId: scan.id,
      sourceName,
      sourceKind: "url",
      scansLeft: Math.max(0, access.scansLeft - 1),
    });
  }

  let archive: Buffer;
  let sourceName: string;
  let sourceKind: "zip" | "folder" | "file";

  try {
    if (single instanceof File) {
      if (kind === "file") {
        // Single-file vulnerability check: the worker scans archives, so one
        // source file is packed as a one-entry zip under its own name. It is
        // a scan like any other and spends one slot of the daily/monthly
        // allowance through the same gate.
        if (single.size > MAX_BYTES) {
          return badRequest(`File too large (max ${MAX_UPLOAD_MB} MB).`, 413);
        }
        if (single.size === 0) return badRequest("That file is empty.");
        const bytes = new Uint8Array(await single.arrayBuffer());
        if (bytes.includes(0)) {
          return badRequest(
            "Upload a source or text file. Binary files cannot be checked one file at a time — zip the project to scan it."
          );
        }
        // No text content guard here, for the same reason the .zip path has
        // none: the file is packed into the archive and the pipeline treats
        // it as untrusted data. The LIVE prompt-injection rule would reject
        // legitimate source files that contain injection-shaped text (for
        // example an SQL dump storing AI prompts) — exactly what this check
        // exists to scan.
        const entryPath = safeEntryPath(single.name) ?? "file";
        const built = buildZip([{ path: entryPath, data: bytes }]);
        if (built.archive.byteLength > MAX_BYTES) {
          return badRequest(`File too large (max ${MAX_UPLOAD_MB} MB).`, 413);
        }
        archive = built.archive;
        sourceName = single.name.slice(0, 80) || "file";
        sourceKind = "file";
      } else if (!single.name.toLowerCase().endsWith(".zip")) {
        return badRequest("Upload a .zip of your project, or paste the folder itself.");
      } else {
      if (single.size > MAX_BYTES) {
        return badRequest(`Archive too large (max ${MAX_UPLOAD_MB} MB).`, 413);
      }
      if (single.size < 22) {
        return badRequest("That archive looks empty.");
      }
      archive = Buffer.from(await single.arrayBuffer());
      const magic = [archive[0], archive[1]];
      if (magic[0] !== ZIP_MAGIC[0] || magic[1] !== ZIP_MAGIC[1]) {
        return badRequest("That file is not a valid .zip archive.");
      }
      // Read the central directory before anything is stored or extracted: a
      // bomb is refused here for the price of a header parse, instead of after
      // a gigabyte of /tmp, a database write, and a burned daily scan. The
      // extractor re-runs the same checks — this is the early exit, not the
      // only gate.
      try {
        const preflight = await preflightZip(archive);
        if (preflight.entries === 0) {
          return badRequest(
            "No scannable source files found — that archive is all assets, dependencies or build output."
          );
        }
      } catch (err) {
        if (err instanceof UnsafeArchiveError) return badRequest(err.message);
        return badRequest("That file is not a valid .zip archive.");
      }
      sourceName = single.name.replace(/\.zip$/i, "").slice(0, 80) || "upload";
      sourceKind = "zip";
      }
    } else if (many.length > 0) {
      const rawPaths = form.getAll("paths").map((p) => String(p));
      const entries = await Promise.all(
        many.map(async (file, i) => ({
          path: safeEntryPath(rawPaths[i] ?? file.name) ?? `file-${i}`,
          data: new Uint8Array(await file.arrayBuffer()),
        }))
      );

      const usable = entries.filter((e) => !shouldSkipPath(e.path));
      if (usable.length === 0) {
        return badRequest("No scannable files found. Skip node_modules and try again.");
      }

      // Content observers on the pasted sources — plain text, and exactly
      // what the analyst panel reads excerpts from later. Bounded slice so
      // the edge call stays cheap; a .zip is binary here and skips this
      // (its contents get the pipeline's own analysis after extraction).
      // Before storing anything: a flagged upload burns no storage space.
      let promptText = "";
      for (const entry of usable) {
        if (promptText.length >= PROMPT_ANALYSIS_LIMIT) break;
        promptText += `# ${entry.path}\n${Buffer.from(entry.data).toString("utf8")}\n`;
      }
      const folderFlagged = await arcjetContentGuard(req, promptText);
      if (folderFlagged) return folderFlagged;

      const built = buildZip(entries);
      if (built.archive.byteLength > MAX_BYTES) {
        return badRequest(`Project too large after packing (max ${MAX_UPLOAD_MB} MB).`, 413);
      }
      archive = built.archive;
      sourceName =
        topFolderName(entries.map((e) => e.path))?.slice(0, 80) ??
        `pasted-project-${new Date().toISOString().slice(0, 10)}`;
      sourceKind = "folder";
    } else {
      return badRequest("Attach a .zip file, or select a folder to scan.");
    }
  } catch (err) {
    if (err instanceof ZipError) return badRequest(err.message);
    return badRequest("Could not read that upload.");
  }

  // An archive that cannot be stored is not a scan. Check before writing so
  // the visitor hears the real reason, and catch the write too: when the volume
  // fills between the two, Postgres throws and an unhandled route error would
  // surface as an opaque 500 with no message the form can show.
  if (!(await hasRoomFor(archive.byteLength))) {
    return badRequest(NO_ROOM, 507);
  }

  let created: Awaited<ReturnType<typeof createScan>>;
  try {
    created = await createScan({ ownerId, sourceName, sourceKind, archive, gate });
  } catch (err) {
    if (err instanceof ArchiveStoreError) {
      console.error("[scans] archive store rejected the upload", err);
      return badRequest("Could not store the uploaded archive. Try again shortly.", 503);
    }
    console.error("[scans] could not store the uploaded archive", err);
    return badRequest(NO_ROOM, 507);
  }
  if (!created.ok) {
    if (created.reason === "active_limit") {
      return tooMany(60, "A scan is already running for this account. Wait for it to finish.");
    }
    return NextResponse.json(
      access.trialActive ? trialDailyLimitBody() : monthlyLimitBody(),
      { status: 402 }
    );
  }
  const scan = created.scan;
  trackFunnel("scan_started", { ownerId, props: { kind: sourceKind } });
  // The scan row and its queue row were committed by createScan. This returns
  // immediately; the worker claims the job and reads the archive back from
  // storage. That extra read is the price of not pinning a user scan to a
  // 300-second HTTP invocation.
  dispatchInlineScan(scan.id, () => revalidateTag(scanListTag(ownerId)));
  void refreshUserProfile().catch(() => {});

  return NextResponse.json({
    ok: true,
    scanId: scan.id,
    sourceName,
    sourceKind,
    scansLeft: Math.max(0, access.scansLeft - 1),
  });
}
