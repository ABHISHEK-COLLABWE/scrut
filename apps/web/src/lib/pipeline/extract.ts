import { createWriteStream } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { resolve, sep } from "node:path";
import type { Entry } from "yauzl";
import {
  formatMb,
  MAX_ENTRIES,
  MAX_FILE_SIZE,
  MAX_PATH_DEPTH,
  MAX_PATH_LENGTH,
  PER_FILE_RATIO_FLOOR,
  MAX_COMPRESSION_RATIO,
  uncompressedBudget,
} from "../zip-limits";

/**
 * Extract a zip to destDir with hardening against:
 * - zip-slip (entries escaping destDir via ../ or absolute paths)
 * - decompression bombs (entry count, total size, expansion ratio, per-file ratio)
 * - symlink-ish weirdness (only regular files and directories are extracted)
 *
 * Everything in the archive is untrusted input. The checks run against the
 * central directory *before* an entry is opened, so a bomb is refused before
 * its bytes reach the disk, and again while streaming in case the declared
 * sizes lie.
 */

export class UnsafeArchiveError extends Error {}

interface CheckState {
  bytes: number;
  budget: number;
  files: number;
}

/** Unix file-type bits from the external attributes, when the zip came from Unix. */
const S_IFMT = 0o170000;
const S_IFREG = 0o100000;
const S_IFDIR = 0o040000;

function fileTypeOf(entry: Entry): number {
  const madeByUnix = entry.versionMadeBy >> 8 === 3;
  return madeByUnix ? (entry.externalFileAttributes >>> 16) & S_IFMT : 0;
}

/**
 * Validate one entry against the limits and charge its declared size to the
 * budget. Returns the resolved absolute target for a regular file.
 */
function assessEntry(entry: Entry, destRoot: string, state: CheckState): string {
  const name = entry.fileName;

  // NUL truncates paths in the syscall layer; backslashes are a Windows
  // separator that POSIX treats as part of the name, so `a\..\..\x` would
  // otherwise survive as one harmless-looking file.
  if (name.includes("\0")) throw new UnsafeArchiveError("archive entry has a NUL byte in its name");
  if (name.includes("\\")) {
    throw new UnsafeArchiveError(`unsafe entry path: ${name.slice(0, 120)}`);
  }
  if (name.length > MAX_PATH_LENGTH) {
    throw new UnsafeArchiveError(`entry path is too long (${name.length} characters)`);
  }
  if (name.startsWith("/") || name.includes("..") || /^[a-zA-Z]:/.test(name)) {
    throw new UnsafeArchiveError(`unsafe entry path: ${name.slice(0, 120)}`);
  }
  if (name.split("/").filter(Boolean).length > MAX_PATH_DEPTH) {
    throw new UnsafeArchiveError(`entry path is nested too deeply: ${name.slice(0, 120)}`);
  }

  // Normalize and re-check containment. resolve() always returns an absolute
  // path, so it is compared against an absolute root.
  const target = resolve(destRoot, name);
  if (target !== destRoot && !target.startsWith(destRoot + sep)) {
    throw new UnsafeArchiveError(`entry escapes destination: ${name.slice(0, 120)}`);
  }

  const type = fileTypeOf(entry);
  if (type !== 0 && type !== S_IFREG && type !== S_IFDIR) {
    // Symlinks, devices, fifos and sockets. yauzl would write the link target
    // as a regular file rather than create the link, but refusing here keeps
    // that a property of this code rather than of the zip library.
    throw new UnsafeArchiveError(`archive contains a non-regular entry: ${name.slice(0, 120)}`);
  }

  if (name.endsWith("/")) {
    return target;
  }

  if (entry.uncompressedSize > MAX_FILE_SIZE) {
    throw new UnsafeArchiveError(
      `file too large: ${name} (${formatMb(entry.uncompressedSize)}, limit ${formatMb(MAX_FILE_SIZE)} per file)`
    );
  }

  // Per-entry expansion: a declared 200 MB out of 20 KB is a bomb whatever the
  // archive as a whole looks like.
  const perFileCeiling = Math.max(
    PER_FILE_RATIO_FLOOR,
    entry.compressedSize * MAX_COMPRESSION_RATIO
  );
  if (entry.uncompressedSize > perFileCeiling) {
    throw new UnsafeArchiveError(
      `suspicious compression ratio on ${name.slice(0, 120)} (${formatMb(entry.uncompressedSize)} from ${formatMb(entry.compressedSize)})`
    );
  }

  state.bytes += entry.uncompressedSize;
  if (state.bytes > state.budget) {
    throw new UnsafeArchiveError(
      `archive expands past the ${formatMb(state.budget)} limit for an upload this size — ` +
        `a zip this size may not expand past ${MAX_COMPRESSION_RATIO}x; exclude build output and media`
    );
  }
  return target;
}

/**
 * Read the central directory and apply every limit without writing anything.
 *
 * The upload route runs this before the archive is accepted, so a bomb costs
 * a parse instead of a gigabyte of /tmp and a burned daily scan. It shares
 * assessEntry with the extractor, so the two cannot disagree about what is
 * safe.
 */
const PREFLIGHT_ROOT = resolve("/archive-preflight");

export async function preflightZip(
  archive: Buffer
): Promise<{ entries: number; bytes: number }> {
  const yauzl = await import("yauzl");
  const budget = uncompressedBudget(archive.byteLength);

  return new Promise((res, rej) => {
    yauzl.fromBuffer(archive, { lazyEntries: true, autoClose: true }, (err, zipfile) => {
      if (err || !zipfile) return rej(new UnsafeArchiveError("That file is not a valid .zip archive."));
      if (zipfile.entryCount > MAX_ENTRIES) {
        return rej(
          new UnsafeArchiveError(`archive has ${zipfile.entryCount} entries (limit ${MAX_ENTRIES})`)
        );
      }

      const state: CheckState = { bytes: 0, budget, files: 0 };
      let closed = false;
      const fail = (e: Error) => {
        if (closed) return;
        closed = true;
        zipfile.close();
        rej(e);
      };

      zipfile.on("entry", (entry: Entry) => {
        try {
          assessEntry(entry, PREFLIGHT_ROOT, state);
          if (!entry.fileName.endsWith("/")) state.files++;
          zipfile.readEntry();
        } catch (e) {
          fail(e as Error);
        }
      });
      zipfile.on("end", () => {
        if (closed) return;
        closed = true;
        res({ entries: state.files, bytes: state.bytes });
      });
      zipfile.on("error", () => fail(new UnsafeArchiveError("That file is not a valid .zip archive.")));
      zipfile.readEntry();
    });
  });
}

export async function extractZip(
  zipPath: string,
  destDir: string,
  signal?: AbortSignal
): Promise<{ files: number; bytes: number }> {
  await mkdir(destDir, { recursive: true });
  // Resolve once and compare against the resolved root. `resolve(destDir, name)`
  // always returns an absolute path, so testing it against a relative destDir
  // (`UPLOAD_DIR=./data/uploads`, the documented setting) rejected every single
  // entry as "escaping the destination" and made every scan fail.
  const destRoot = resolve(destDir);
  const yauzl = await import("yauzl");
  const { size: archiveBytes } = await stat(zipPath);
  const budget = uncompressedBudget(archiveBytes);

  return new Promise((res, rej) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (err, zipfile) => {
      if (err || !zipfile) return rej(err ?? new Error("cannot open zip"));
      if (zipfile.entryCount > MAX_ENTRIES) {
        return rej(
          new Error(`zip has too many entries (${zipfile.entryCount}, limit ${MAX_ENTRIES})`)
        );
      }

      const state: CheckState = { bytes: 0, budget, files: 0 };
      let closed = false;

      const onAbort = () => {
        if (!closed) {
          closed = true;
          zipfile.close();
          rej(new Error("aborted"));
        }
      };
      signal?.addEventListener("abort", onAbort, { once: true });

      const fail = (e: Error) => {
        signal?.removeEventListener("abort", onAbort);
        if (!closed) {
          closed = true;
          zipfile.close();
          rej(e);
        }
      };

      zipfile.readEntry();

      zipfile.on("entry", (entry: Entry) => {
        if (closed) return;

        let target: string;
        try {
          target = assessEntry(entry, destRoot, state);
        } catch (e) {
          return fail(e as Error);
        }

        if (entry.fileName.endsWith("/")) {
          return zipfile.readEntry();
        }

        zipfile.openReadStream(entry, async (err2, readStream) => {
          if (err2 || !readStream) return fail(err2 ?? new Error("cannot read entry"));
          try {
            await mkdir(target.slice(0, target.lastIndexOf(sep)), { recursive: true });
            state.files++;
            await pipeline(readStream, createWriteStream(target));
            zipfile.readEntry();
          } catch (e) {
            fail(e as Error);
          }
        });
      });

      zipfile.on("end", () => {
        signal?.removeEventListener("abort", onAbort);
        if (!closed) {
          closed = true;
          res({ files: state.files, bytes: state.bytes });
        }
      });
      zipfile.on("error", fail);
    });
  });
}

export async function assertDirExists(p: string): Promise<void> {
  const st = await stat(p).catch(() => null);
  if (!st || !st.isDirectory()) throw new Error(`missing directory: ${p}`);
}
