import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { data } from "@vibesec/db";
import { archiveStoreConfigured, deleteArchive } from "@/lib/archive-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_PER_RUN = 100;

function authorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = Buffer.from(req.headers.get("authorization") ?? "");
  const want = Buffer.from(`Bearer ${secret}`);
  return given.length === want.length && timingSafeEqual(given, want);
}

/**
 * Collect S3 archives the pipeline never deleted.
 *
 * The pipeline clears the archive in its `finally`, so a key left on a
 * done/failed row is a worker that died between the upload and the cleanup.
 * The Convex reaper already collects `_storage` blobs (it owns them), but an
 * S3 object is invisible to Convex — this is the only pass that can delete it.
 *
 * Fails closed: an unset secret is a 503, never an open delete endpoint.
 * Without a bucket there is nothing to sweep, because every archive is Convex
 * storage and the reaper owns that.
 */
export async function GET(req: Request) {
  if (!process.env.CRON_SECRET) {
    return NextResponse.json({ error: "cron_secret_unset" }, { status: 503 });
  }
  if (!authorized(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!archiveStoreConfigured()) {
    return NextResponse.json({ ok: true, swept: 0, reason: "no_archive_store" });
  }

  const rows = await data.scans.listArchiveKeys(MAX_PER_RUN);
  let swept = 0;
  for (const row of rows) {
    try {
      await deleteArchive(row.archiveKey);
      // Clear only after the object is gone: a failed delete keeps the key so
      // the next run retries it rather than orphaning the object for good.
      await data.scans.clearArchive(row.id);
      swept += 1;
    } catch (err) {
      console.error("[archive-sweep] could not collect", row.id, err);
    }
  }
  return NextResponse.json({ ok: true, seen: rows.length, swept });
}
