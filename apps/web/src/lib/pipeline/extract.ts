import { createWriteStream } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { resolve, sep } from "node:path";
import type { Entry, ZipFile } from "yauzl";
import { UserSafeError } from "../failure.js";
import { isScannableEntry } from "../scan-scope";
import {
  formatMb,
  MAX_ENTRIES,
  MAX_FILE_SIZE,
  MAX_PATH_DEPTH,
  MAX_PATH_LENGTH,
  MAX_SCAN_FILE_SIZE,
  PER_FILE_RATIO_FLOOR,
  MAX_COMPRESSION_RATIO,
  scratchBytes,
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
  skippedFiles: number;
  skippedBytes: number;
}

/** Per-entry verdict: validate everything, extract only what is scannable. */
interface Assessment {
  target: string;
  extract: boolean;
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
 * Validate one entry and decide whether it is worth extracting.
 *
 * Every entry gets the path/type checks — a traversal name is refused whether
 * or not we intended to write it. Entries no consumer can read (dependency
 * trees, build output, media, generated bundles, anything over
 * MAX_SCAN_FILE_SIZE) are skipped: not decompressed, not charged to the disk
 * budget, counted as "skipped" for the transcript.
 */
function assessEntry(entry: Entry, destRoot: string, state: CheckState): Assessment {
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
    return { target, extract: false };
  }

  if (!isScannableEntry(name, entry.uncompressedSize, MAX_SCAN_FILE_SIZE)) {
    state.skippedFiles++;
    state.skippedBytes += entry.uncompressedSize;
    return { target, extract: false };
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
        `the upload plus what it extracts must fit the scan's scratch disk; exclude build output and media`
    );
  }
  return { target, extract: true };
}

/**
 * Count an entry's real bytes and refuse to write past what its central
 * directory declared.
 *
 * `assessEntry` charges the *declared* size to the archive budget, so a header
 * that understates its payload buys an unbounded write into /tmp. A well-formed
 * archive never expands past its own declaration, which makes the declaration
 * the strictest ceiling available — anything above it is a lie, not a quirk.
 */
function byteCap(name: string, declared: number): Transform {
  let written = 0;
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      written += chunk.byteLength;
      if (written > declared) {
        callback(
          new UnsafeArchiveError(
            `${name.slice(0, 120)} is larger than its header declares — refusing to extract it`
          )
        );
        return;
      }
      callback(null, chunk);
    },
  });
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

/** Walk the central directory without writing anything, shared by both preflights. */
function checkCentralDirectory(
  zipfile: ZipFile,
  budget: number
): Promise<{ entries: number; bytes: number; skippedFiles: number; skippedBytes: number }> {
  return new Promise((res, rej) => {
    if (zipfile.entryCount > MAX_ENTRIES) {
      zipfile.close();
      return rej(
        new UnsafeArchiveError(`archive has ${zipfile.entryCount} entries (limit ${MAX_ENTRIES})`)
      );
    }

    const state: CheckState = { bytes: 0, budget, files: 0, skippedFiles: 0, skippedBytes: 0 };
    let closed = false;
    const fail = (e: Error) => {
      if (closed) return;
      closed = true;
      zipfile.close();
      rej(e);
    };

    zipfile.on("entry", (entry: Entry) => {
      try {
        const { extract } = assessEntry(entry, PREFLIGHT_ROOT, state);
        if (extract) state.files++;
        zipfile.readEntry();
      } catch (e) {
        fail(e as Error);
      }
    });
    zipfile.on("end", () => {
      if (closed) return;
      closed = true;
      res({
        entries: state.files,
        bytes: state.bytes,
        skippedFiles: state.skippedFiles,
        skippedBytes: state.skippedBytes,
      });
    });
    zipfile.on("error", () => fail(new UnsafeArchiveError("That file is not a valid .zip archive.")));
    zipfile.readEntry();
  });
}

export async function preflightZip(
  archive: Buffer
): Promise<{ entries: number; bytes: number; skippedFiles: number; skippedBytes: number }> {
  const yauzl = await import("yauzl");
  const budget = uncompressedBudget(archive.byteLength, scratchBytes());

  return new Promise((res, rej) => {
    yauzl.fromBuffer(archive, { lazyEntries: true, autoClose: true }, (err, zipfile) => {
      if (err || !zipfile) return rej(new UnsafeArchiveError("That file is not a valid .zip archive."));
      checkCentralDirectory(zipfile, budget).then(res, rej);
    });
  });
}

/**
 * Same checks, reading the archive from disk.
 *
 * The chunked intake assembles slices straight onto /tmp (holding such an archive
 * upload in memory twice was the old ceiling), so by preflight time the zip
 * exists only as a file. The budget is computed from its real byte size, which
 * is what the extractor will also see.
 */
export async function preflightZipFile(
  zipPath: string
): Promise<{ entries: number; bytes: number; skippedFiles: number; skippedBytes: number }> {
  const yauzl = await import("yauzl");
  const { size } = await stat(zipPath);
  const budget = uncompressedBudget(size, scratchBytes());

  return new Promise((res, rej) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (err, zipfile) => {
      if (err || !zipfile) return rej(new UnsafeArchiveError("That file is not a valid .zip archive."));
      checkCentralDirectory(zipfile, budget).then(res, rej);
    });
  });
}

export async function extractZip(
  zipPath: string,
  destDir: string,
  signal?: AbortSignal
): Promise<{ files: number; bytes: number; skippedFiles: number; skippedBytes: number }> {
  await mkdir(destDir, { recursive: true });
  // Resolve once and compare against the resolved root. `resolve(destDir, name)`
  // always returns an absolute path, so testing it against a relative destDir
  // (`UPLOAD_DIR=./data/uploads`, the documented setting) rejected every single
  // entry as "escaping the destination" and made every scan fail.
  const destRoot = resolve(destDir);
  const yauzl = await import("yauzl");
  const { size: archiveBytes } = await stat(zipPath);
  const budget = uncompressedBudget(archiveBytes, scratchBytes());

  return new Promise((res, rej) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (err, zipfile) => {
      if (err || !zipfile) return rej(err ?? new Error("cannot open zip"));
      if (zipfile.entryCount > MAX_ENTRIES) {
        return rej(
          new Error(`zip has too many entries (${zipfile.entryCount}, limit ${MAX_ENTRIES})`)
        );
      }

      const state: CheckState = { bytes: 0, budget, files: 0, skippedFiles: 0, skippedBytes: 0 };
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

        let assessment: Assessment;
        try {
          assessment = assessEntry(entry, destRoot, state);
        } catch (e) {
          return fail(e as Error);
        }
        const { target, extract } = assessment;

        if (!extract) {
          return zipfile.readEntry();
        }

        zipfile.openReadStream(entry, async (err2, readStream) => {
          if (err2 || !readStream) return fail(err2 ?? new Error("cannot read entry"));

          // yauzl starts flowing the entry the moment it hands it back, so a
          // header that lies can error before the await below returns. An
          // `error` event with no listener is an uncaught exception that kills
          // the function, so one is attached before anything is awaited.
          let streamError: Error | null = null;
          readStream.on("error", (e: Error) => {
            streamError = e;
          });

          try {
            await mkdir(target.slice(0, target.lastIndexOf(sep)), { recursive: true });
            if (streamError) throw streamError;
            state.files++;
            await pipeline(
              readStream,
              byteCap(entry.fileName, entry.uncompressedSize),
              createWriteStream(target)
            );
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
          res({
            files: state.files,
            bytes: state.bytes,
            skippedFiles: state.skippedFiles,
            skippedBytes: state.skippedBytes,
          });
        }
      });
      zipfile.on("error", fail);
    });
  });
}

export async function assertDirExists(p: string): Promise<void> {
  const st = await stat(p).catch(() => null);
  if (!st || !st.isDirectory()) {
    // The path is the run's own scratch layout — infrastructure detail, not
    // something the owner's transcript should carry.
    console.warn(`[extract] missing directory: ${p}`);
    throw new UserSafeError(
      "the extracted project layout was incomplete — start the scan again"
    );
  }
}
