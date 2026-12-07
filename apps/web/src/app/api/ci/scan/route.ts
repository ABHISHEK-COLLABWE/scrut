import { NextResponse } from "next/server";
import { revalidateTag } from "next/cache";
import { data } from "@scrut/db";
import { createScan, countCompletedScans, scanListTag } from "@/lib/scans";
import { dispatchInlineScan } from "@/lib/scan-dispatch";
import { isProUser } from "@/lib/auth";
import { bearerToken, hashCiToken } from "@/lib/ci-token";
import { PRO_SCANS_PER_MONTH } from "@/lib/pricing";
import {
  PAYWALL_ENABLED,
  monthlyLimitBody,
  startOfUtcMonth,
  upgradeRequiredBody,
} from "@/lib/trials";
import { preflightZip, UnsafeArchiveError } from "@/lib/pipeline/extract";
import { queueBusyResponse, queueIsFull } from "@/lib/queue";
import { rateLimit, tooMany } from "@/lib/rate-limit";
import { trackFunnel } from "@/lib/funnel";
import { effectiveUploadMb } from "@/lib/upload-limit";

export const runtime = "nodejs";
// Starting a scan from CI only stores and enqueues it. The standalone worker
// runs the pipeline; this route never waits for a report.
export const maxDuration = 60;

/**
 * CI entry point: start a scan with a bearer token instead of a session.
 *
 *   POST /api/ci/scan
 *   Authorization: Bearer scrut_ci_…
 *   Content-Type: multipart/form-data
 *   file=@project.zip
 *
 * Answers `{ scanId, pollUrl }` immediately. `GET pollUrl` reports the verdict.
 * The scan consumes the same monthly allowance as the dashboard: a CI token is
 * not a second plan.
 */

const MAX_UPLOAD_MB = effectiveUploadMb(
  process.env.MAX_UPLOAD_MB ? Number(process.env.MAX_UPLOAD_MB) : undefined,
  Boolean(process.env.VERCEL)
);
const MAX_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
const ZIP_MAGIC = [0x50, 0x4b];

function unauthorized(message: string) {
  return NextResponse.json({ error: "unauthorized", message }, { status: 401 });
}

export async function POST(req: Request) {
  const raw = bearerToken(req);
  if (!raw) {
    return unauthorized(
      "Send an API token: Authorization: Bearer scrut_ci_… Create one in the dashboard."
    );
  }

  const token = await data.tokens.findByHash(hashCiToken(raw));
  if (!token || token.revokedAt) {
    return unauthorized("That CI token is not valid. Mint a new one in the dashboard.");
  }
  // Cheap first-past rate limit per token, so a misconfigured loop is stopped
  // before it burns the monthly allowance and the queue.
  const rl = rateLimit(`ci-scan:${token.id}`, 30, 60 * 60 * 1000);
  if (!rl.ok) return tooMany(rl.retryAfterSec, "Too many CI scans from this token. Try again later.");

  const ownerId = token.ownerId;
  const owner = await data.users.getByClerk(ownerId);
  if (!owner) {
    return NextResponse.json(
      { error: "owner_missing", message: "The account behind this token no longer exists." },
      { status: 403 }
    );
  }

  // No free scans: a token spends the same Pro allowance as the dashboard.
  const isPro = PAYWALL_ENABLED ? await isProUser(ownerId) : true;
  if (PAYWALL_ENABLED && !isPro) {
    return NextResponse.json(upgradeRequiredBody(), { status: 402 });
  }
  const monthStart = startOfUtcMonth();
  const usedThisMonth = await countCompletedScans(ownerId, monthStart);
  if (PAYWALL_ENABLED && isPro && usedThisMonth >= PRO_SCANS_PER_MONTH) {
    return NextResponse.json(monthlyLimitBody(), { status: 402 });
  }
  const gate =
    PAYWALL_ENABLED && isPro
      ? { since: monthStart, windowLimit: PRO_SCANS_PER_MONTH }
      : null;

  if (await queueIsFull()) return queueBusyResponse();

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    const declared = Number(req.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > MAX_BYTES) {
      return NextResponse.json(
        {
          error: "too_large",
          message: `Archive too large (max ${MAX_UPLOAD_MB} MB). Zip only your source.`,
        },
        { status: 413 }
      );
    }
    return NextResponse.json(
      { error: "bad_upload", message: "Could not read the upload. Send a .zip as `file`." },
      { status: 400 }
    );
  }

  const single = form.get("file");
  if (!(single instanceof File)) {
    return NextResponse.json(
      { error: "bad_upload", message: "Attach the project as `file` (a .zip)." },
      { status: 400 }
    );
  }
  if (!single.name.toLowerCase().endsWith(".zip")) {
    return NextResponse.json(
      { error: "bad_upload", message: "That is not a .zip archive." },
      { status: 400 }
    );
  }
  if (single.size > MAX_BYTES) {
    return NextResponse.json(
      {
        error: "too_large",
        message: `Archive too large (max ${MAX_UPLOAD_MB} MB). Zip only your source.`,
      },
      { status: 413 }
    );
  }
  if (single.size < 22) {
    return NextResponse.json(
      { error: "bad_upload", message: "That archive looks empty." },
      { status: 400 }
    );
  }

  const archive = Buffer.from(await single.arrayBuffer());
  if (archive[0] !== ZIP_MAGIC[0] || archive[1] !== ZIP_MAGIC[1]) {
    return NextResponse.json(
      { error: "bad_upload", message: "That file is not a valid .zip archive." },
      { status: 400 }
    );
  }
  try {
    const preflight = await preflightZip(archive);
    if (preflight.entries === 0) {
      return NextResponse.json(
        {
          error: "empty_archive",
          message:
            "No scannable source files found — that archive is all assets, dependencies or build output.",
        },
        { status: 400 }
      );
    }
  } catch (err) {
    return NextResponse.json(
      {
        error: "bad_upload",
        message:
          err instanceof UnsafeArchiveError
            ? err.message
            : "That file is not a valid .zip archive.",
      },
      { status: 400 }
    );
  }

  const sourceName =
    single.name.replace(/\.zip$/i, "").trim().slice(0, 80) || "ci-upload";

  const created = await createScan({
    ownerId,
    sourceName,
    sourceKind: "zip",
    archive,
    gate,
  });
  if (!created.ok) {
    if (created.reason === "active_limit") {
      return tooMany(60, "A scan is already running for this account. Wait for it to finish.");
    }
    return NextResponse.json(monthlyLimitBody(), { status: 402 });
  }

  const scan = created.scan;
  trackFunnel("scan_started", { ownerId, props: { kind: "ci" } });
  // Last-used is cosmetic; it must not delay the response.
  void data.tokens.touch(token.id).catch(() => {});
  dispatchInlineScan(scan.id, () => revalidateTag(scanListTag(ownerId)));

  return NextResponse.json(
    {
      ok: true,
      scanId: scan.id,
      sourceName,
      scansLeft: Math.max(0, PRO_SCANS_PER_MONTH - usedThisMonth - 1),
      pollUrl: `/api/ci/scan/${scan.id}`,
      dashboardUrl: `/scan/${scan.id}`,
    },
    { status: 202 }
  );
}
