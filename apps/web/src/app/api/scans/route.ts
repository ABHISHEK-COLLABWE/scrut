import { NextResponse, after } from "next/server";
import { createScan, countCompletedScans } from "@/lib/scans";
import { processScanJob } from "@/lib/pipeline";
import { FREE_SCAN_LIMIT, PAYWALL_ENABLED } from "@/lib/trials";
import { getVisitorId } from "@/lib/visitor";
import { buildZip, shouldSkipPath, safeEntryPath, topFolderName, ZipError } from "@/lib/zip";
import { clientIp, rateLimit, tooMany } from "@/lib/rate-limit";
import { effectiveUploadMb } from "@/lib/upload-limit";

export const runtime = "nodejs";
// The scan itself runs after the response, inside this invocation's lifetime.
// PaaS platforms cap this per plan, so the pipeline has to stay short: with the
// JS-only scanners a normal project finishes well inside it.
export const maxDuration = 60;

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
 * Accept a project and queue a real scan.
 *
 * Two shapes arrive here:
 *   - one `.zip` (field `file`) — passed through unchanged
 *   - many files with relative paths (field `files`, plus `paths`) — a pasted
 *     folder, which we zip server-side so the worker only has one code path
 *
 * The archive is stored on the scan row rather than on disk: the web and worker
 * services do not share a filesystem in production, and a scan that lost its
 * input would fail silently the moment they were split.
 */
export async function POST(req: Request) {
  const visitorId = await getVisitorId();
  if (!visitorId) {
    return badRequest("Your session cookie is missing. Reload the page and try again.", 409);
  }

  // Every scan costs CPU and (with an API key configured) real tokens. Cap per
  // visitor and per IP so one client cannot loop us into a bill.
  const ip = clientIp(req);
  const rl = rateLimit(`scan:${visitorId}:${ip}`, 10, 60 * 60 * 1000);
  if (!rl.ok) {
    return tooMany(rl.retryAfterSec, "Too many scans started from this network. Try again later.");
  }

  // Enforced server-side. The client shows the paywall, but a client-side check
  // is decoration: a loop of POSTs would otherwise bypass it entirely.
  // While PAYWALL_ENABLED is false this entire gate is skipped — the cap is a
  // flag away, not a rewrite away.
  const used = await countCompletedScans(visitorId);
  const trialsLeft = Math.max(0, FREE_SCAN_LIMIT - used);
  if (PAYWALL_ENABLED && trialsLeft <= 0) {
    return NextResponse.json(
      {
        error: "free_limit_reached",
        message: `You've used all ${FREE_SCAN_LIMIT} free scans.`,
      },
      { status: 402 }
    );
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return badRequest("Expected a file upload.");
  }

  const single = form.get("file");
  const many = form.getAll("files").filter((f): f is File => f instanceof File);

  let archive: Buffer;
  let sourceName: string;
  let sourceKind: "zip" | "folder";

  try {
    if (single instanceof File) {
      if (!single.name.toLowerCase().endsWith(".zip")) {
        return badRequest("Upload a .zip of your project, or paste the folder itself.");
      }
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
      sourceName = single.name.replace(/\.zip$/i, "").slice(0, 80) || "upload";
      sourceKind = "zip";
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

  const scan = await createScan({ ownerId: visitorId, sourceName, sourceKind, archive });

  // Kick the pipeline off after the response is flushed. `after()` keeps this
  // invocation alive until the work settles, which is what makes a real scan
  // possible without a separate worker process to host it.
  after(async () => {
    try {
      await processScanJob({ scanId: scan.id });
    } catch (err) {
      // processScanJob records its own failures on the row; this is only for the
      // case where it could not even do that.
      console.error(`[scan ${scan.id}] pipeline threw`, err);
    }
  });

  return NextResponse.json({
    ok: true,
    scanId: scan.id,
    sourceName,
    sourceKind,
    trialsLeft: trialsLeft - 1,
  });
}
