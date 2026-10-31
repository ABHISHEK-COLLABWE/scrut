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
 *   MAX_ZIP_RATIO            expansion per byte       default 50
 *
 * Two times the upload ceiling is the honest headroom for source: a zip of
 * text and images expands well past 1:1, so a 1:1 guard would just move the
 * same rejection downstream, to the disk. The ratio guard below is what keeps
 * that headroom honest when the archive is a bomb rather than a project.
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

/**
 * Largest entry worth putting on disk for scanning. Above this the extractor
 * skips the entry instead of refusing the archive: the lint pass reads at most
 * 4 MB per file and the malware pass 512 KB, so a bigger file is disk cost
 * with no analysis behind it. Lockfiles and manifests fit comfortably.
 */
export const MAX_SCAN_FILE_SIZE = positiveNumber("MAX_ZIP_EXTRACT_MB", 16) * 1024 * 1024;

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

/**
 * Expansion ceiling — bytes out per byte in.
 *
 * The absolute total above is a poor bomb guard on its own: on Vercel the
 * request body dies at ~4.5 MB, but MAX_TOTAL_UNCOMPRESSED still defaults to
 * 2 x MAX_UPLOAD_MB (1 GB when the env var is unset). A 4 MB archive of zeros
 * therefore passes every size check and writes up to a gigabyte — more than
 * the 512 MB /tmp the function gets — before anything notices. The ratio is
 * what ties the bytes written to the bytes actually uploaded.
 *
 * 50:1 clears real source comfortably (minified bundles land around 4-6:1,
 * repetitive generated code around 20-30:1) and leaves a 4.5 MB upload at
 * ~225 MB on disk instead of 1 GB.
 */
export const MAX_COMPRESSION_RATIO = Math.floor(positiveNumber("MAX_ZIP_RATIO", 50));

/** Ratio checks only bite once an archive is big enough to be worth expanding. */
export const RATIO_CHECK_FLOOR = 32 * 1024 * 1024;

/**
 * Writable scratch a serverless function gets. The zip and the tree extracted
 * from it live there at the same time (the extractor streams out of the zip,
 * it does not delete it first), so the archive's size comes out of this
 * budget — a 500 MB upload under a 1 GB uncompressed allowance would fill 512
 * MB of disk long before it hit the allowance.
 */
export const SCRATCH_DISK_BYTES = 512 * 1024 * 1024;

/** Slack for the runtime, event logs and filesystem overhead. */
export const SCRATCH_SAFETY_BYTES = 32 * 1024 * 1024;

/**
 * The scratch figure that applies here: capped on Vercel, unbounded
 * elsewhere (self-hosted volumes are sized by whoever runs them).
 */
export function scratchBytes(): number {
  return process.env.VERCEL ? SCRATCH_DISK_BYTES : Infinity;
}

/** A single entry is never worth more than this out of a ratio-limited budget. */
export const PER_FILE_RATIO_FLOOR = 8 * 1024 * 1024;

/** Longest path we will create. Well under every OS limit, still absurdly deep. */
export const MAX_PATH_LENGTH = 512;

/** Deepest nesting we will create; traversal depth, not bytes. */
export const MAX_PATH_DEPTH = 32;

/**
 * How many uncompressed bytes this archive may produce in total.
 *
 * Whichever binds first: the configured absolute ceiling, 50x what was
 * uploaded (never below the floor, so tiny archives are not rejected for
 * being efficient), or the scratch disk left once the zip itself is on it.
 */
export function uncompressedBudget(
  compressedBytes: number,
  scratchBytesAvailable: number = Infinity
): number {
  const ratioBudget = Math.max(RATIO_CHECK_FLOOR, compressedBytes * MAX_COMPRESSION_RATIO);
  const diskRoom = Math.max(
    0,
    scratchBytesAvailable - SCRATCH_SAFETY_BYTES - compressedBytes
  );
  return Math.min(MAX_TOTAL_UNCOMPRESSED, ratioBudget, diskRoom);
}
