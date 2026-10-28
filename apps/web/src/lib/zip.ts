import { deflateRawSync } from "node:zlib";
import {
  formatMb,
  MAX_COMPRESSION_RATIO,
  MAX_ENTRIES,
  MAX_FILE_SIZE,
  MAX_TOTAL_UNCOMPRESSED,
  PER_FILE_RATIO_FLOOR,
} from "./zip-limits";

/**
 * Minimal ZIP writer.
 *
 * A pasted folder arrives as many separate files with relative paths, but the
 * worker pipeline only accepts one archive. Rather than add a zip library for
 * this single job, we write the format directly: local file headers, a central
 * directory, and an end-of-central-directory record. Entries are deflated with
 * zlib; anything that does not shrink is stored.
 *
 * The same hardening the extractor applies on the way in is applied here on the
 * way out — no absolute paths, no `..` segments, no directories pretending to
 * be files — so we never produce an archive our own extractor would reject.
 */

export interface ZipEntryInput {
  /** Path inside the archive, using forward slashes. */
  path: string;
  data: Uint8Array;
}

export class ZipError extends Error {}

let crcTable: Uint32Array | null = null;

function getCrcTable(): Uint32Array {
  if (crcTable) return crcTable;
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  crcTable = table;
  return table;
}

export function crc32(data: Uint8Array): number {
  const table = getCrcTable();
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = table[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Clean a client-supplied relative path.
 *
 * Folder uploads send paths like `my-app/src/index.ts`. Windows browsers send
 * backslashes; some send a leading slash. Anything that tries to escape the
 * archive root is dropped rather than silently rewritten.
 */
export function safeEntryPath(raw: string): string | null {
  const normalized = raw.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalized || normalized.endsWith("/")) return null;
  const parts = normalized.split("/").filter((p) => p.length > 0);
  if (parts.length === 0) return null;
  for (const part of parts) {
    if (part === "." || part === "..") return null;
  }
  // Reject Windows drive letters and NUL bytes outright.
  if (/^[a-zA-Z]:/.test(parts[0]!) || normalized.includes("\0")) return null;
  return parts.join("/");
}

/** Directories and junk that should never make the trip to the scanner. */
const SKIP_SEGMENTS = new Set([
  "node_modules",
  ".git",
  ".next",
  "dist",
  "build",
  "coverage",
  ".cache",
  ".venv",
  "venv",
  "__pycache__",
  ".turbo",
  ".parcel-cache",
]);

export function shouldSkipPath(path: string): boolean {
  return path.split("/").some((segment) => SKIP_SEGMENTS.has(segment));
}

export interface BuildZipResult {
  archive: Buffer;
  fileCount: number;
  bytes: number;
}

export function buildZip(entries: ZipEntryInput[]): BuildZipResult {
  const seen = new Set<string>();
  const clean: Array<{ path: string; data: Uint8Array }> = [];
  let totalUncompressed = 0;

  for (const entry of entries) {
    const path = safeEntryPath(entry.path);
    if (!path) continue;
    if (shouldSkipPath(path)) continue;
    if (seen.has(path)) continue;
    if (entry.data.byteLength > MAX_FILE_SIZE) {
      throw new ZipError(
        `${path} is larger than the ${formatMb(MAX_FILE_SIZE)} per-file limit`
      );
    }
    totalUncompressed += entry.data.byteLength;
    if (totalUncompressed > MAX_TOTAL_UNCOMPRESSED) {
      throw new ZipError(`project is larger than the ${formatMb(MAX_TOTAL_UNCOMPRESSED)} limit`);
    }
    if (clean.length >= MAX_ENTRIES) {
      throw new ZipError(`project has more than ${MAX_ENTRIES} files`);
    }
    seen.add(path);
    clean.push({ path, data: entry.data });
  }

  if (clean.length === 0) {
    throw new ZipError("no scannable files were found in that folder");
  }

  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;

  for (const entry of clean) {
    const nameBytes = Buffer.from(entry.path, "utf8");
    const crc = crc32(entry.data);
    const deflated = deflateRawSync(Buffer.from(entry.data), { level: 6 });
    const useDeflate = deflated.byteLength < entry.data.byteLength;
    const payload = useDeflate ? deflated : Buffer.from(entry.data);
    const method = useDeflate ? 8 : 0;

    // The extractor refuses entries that expand past a ratio, so packing one
    // here would produce an archive our own scanner rejects — a folder upload
    // that fails with "suspicious compression ratio" on content the user
    // merely selected. Refuse it at the source, with the same rule.
    const perFileCeiling = Math.max(
      PER_FILE_RATIO_FLOOR,
      payload.byteLength * MAX_COMPRESSION_RATIO
    );
    if (entry.data.byteLength > perFileCeiling) {
      throw new ZipError(
        `${entry.path} compresses far more than any real source file and looks like a decompression bomb`
      );
    }

    const local = Buffer.alloc(30 + nameBytes.length);
    local.writeUInt32LE(0x04034b50, 0); // local file header
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0, 6); // flags
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(0, 10); // mod time
    local.writeUInt16LE(0x21, 12); // mod date (1980-01-01)
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(payload.byteLength, 18);
    local.writeUInt32LE(entry.data.byteLength, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28); // extra length
    nameBytes.copy(local, 30);

    locals.push(local, payload);

    const cd = Buffer.alloc(46 + nameBytes.length);
    cd.writeUInt32LE(0x02014b50, 0); // central directory header
    cd.writeUInt16LE(20, 4); // version made by
    cd.writeUInt16LE(20, 6); // version needed
    cd.writeUInt16LE(0, 8); // flags
    cd.writeUInt16LE(method, 10);
    cd.writeUInt16LE(0, 12); // mod time
    cd.writeUInt16LE(0x21, 14); // mod date
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(payload.byteLength, 20);
    cd.writeUInt32LE(entry.data.byteLength, 24);
    cd.writeUInt16LE(nameBytes.length, 28);
    cd.writeUInt16LE(0, 30); // extra length
    cd.writeUInt16LE(0, 32); // comment length
    cd.writeUInt16LE(0, 34); // disk number start
    cd.writeUInt16LE(0, 36); // internal attributes
    cd.writeUInt32LE(0, 38); // external attributes
    cd.writeUInt32LE(offset, 42); // offset of local header
    nameBytes.copy(cd, 46);

    central.push(cd);
    offset += local.byteLength + payload.byteLength;
  }

  const centralBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); // end of central directory
  eocd.writeUInt16LE(0, 4); // disk number
  eocd.writeUInt16LE(0, 6); // disk with central directory
  eocd.writeUInt16LE(clean.length, 8);
  eocd.writeUInt16LE(clean.length, 10);
  eocd.writeUInt32LE(centralBuf.byteLength, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20); // comment length

  return {
    archive: Buffer.concat([...locals, centralBuf, eocd]),
    fileCount: clean.length,
    bytes: totalUncompressed,
  };
}

/** The top-level folder name in a set of relative paths, for the scan title. */
export function topFolderName(paths: string[]): string | null {
  const first = paths.map(safeEntryPath).find((p): p is string => p !== null);
  if (!first) return null;
  const [head, ...rest] = first.split("/");
  // Only treat it as a folder when everything shares that first segment.
  const shared = paths.every((p) => safeEntryPath(p)?.startsWith(`${head}/`));
  return shared && rest.length > 0 ? head! : null;
}
