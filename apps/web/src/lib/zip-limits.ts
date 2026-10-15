/**
 * Zip-bomb guards, in one place.
 *
 * These ceilings used to be hardcoded — 10 MB per file, 100 MB total — while
 * the route accepted archives up to MAX_UPLOAD_MB. The two disagreed, and the
 * disagreement was the bug: a 116 MB project was happily uploaded, stored, and
 * then refused by the scanner with "file too large". The packer and the
 * extractor disagreed with *each other* too (2000 vs 8000 entries), so the same
 * project could pass one path and fail the other.
 *
 * The guards stay: a decompression bomb is still a bomb, and this is the only
 * thing bounding bytes written to disk per scan. What changed is that they now
 * follow the configured upload ceiling instead of quietly capping a tenth of
 * it, and each one is overridable per deployment:
 *
 *   MAX_ZIP_FILE_MB          one entry                default 250
 *   MAX_ZIP_UNCOMPRESSED_MB  every entry, on disk     default 2 x MAX_UPLOAD_MB
 *   MAX_ZIP_ENTRIES          entry count              default 8000
 *
 * Two times the upload ceiling is the honest headroom for source: a zip of
 * text and images expands well past 1:1, so a 1:1 guard would just move the
 * same rejection downstream, to the disk.
 */

function positiveNumber(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  return Number.isFinite(raw) && raw > 0 ? raw : fallback;
}

/**
 * The upload ceiling as configured — deliberately *not* clamped by the
 * platform body cap, which is already behind us by the time an archive is
 * unpacked. This limit bounds our own disk, not the request.
 */
const UPLOAD_MB = positiveNumber("MAX_UPLOAD_MB", 500);

/** Largest single entry. Big enough for an asset or a lockfile, not a bomb. */
export const MAX_FILE_SIZE = positiveNumber("MAX_ZIP_FILE_MB", 250) * 1024 * 1024;

/** Total bytes extraction may put on disk. The real bomb guard. */
export const MAX_TOTAL_UNCOMPRESSED =
  positiveNumber("MAX_ZIP_UNCOMPRESSED_MB", UPLOAD_MB * 2) * 1024 * 1024;

/**
 * Entry count is convenience, not security: big-but-legit repos (vendored deps,
 * lockfile graphs) blow past 2000 easily. Bytes on disk, not file count, is
 * what actually bounds the damage.
 */
export const MAX_ENTRIES = Math.floor(positiveNumber("MAX_ZIP_ENTRIES", 8_000));

/** "250 MB" / "1.0 GB" — so a refusal states the limit it hit. */
export function formatMb(bytes: number): string {
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${Math.round(mb)} MB`;
}
