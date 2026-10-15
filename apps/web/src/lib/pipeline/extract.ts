import { createWriteStream } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { join, resolve, sep } from "node:path";
import type { Entry } from "yauzl";
import { formatMb, MAX_ENTRIES, MAX_FILE_SIZE, MAX_TOTAL_UNCOMPRESSED } from "../zip-limits";

/**
 * Extract a zip to destDir with hardening against:
 * - zip-slip (entries escaping destDir via ../ or absolute paths)
 * - decompression bombs (entry count + total uncompressed size caps)
 * - symlink-ish weirdness (only regular files and directories are extracted)
 */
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

  return new Promise((res, rej) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (err, zipfile) => {
      if (err || !zipfile) return rej(err ?? new Error("cannot open zip"));
      if (zipfile.entryCount > MAX_ENTRIES) {
        return rej(
          new Error(`zip has too many entries (${zipfile.entryCount}, limit ${MAX_ENTRIES})`)
        );
      }

      let files = 0;
      let bytes = 0;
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

        const name = entry.fileName;
        // Reject absolute paths and traversal
        if (name.startsWith("/") || name.includes("..") || /^[a-zA-Z]:/.test(name)) {
          return fail(new Error(`unsafe entry path: ${name}`));
        }
        // Normalize and re-check containment
        const target = resolve(destRoot, name);
        if (target !== destRoot && !target.startsWith(destRoot + sep)) {
          return fail(new Error(`entry escapes destination: ${name}`));
        }

        if (name.endsWith("/")) {
          // directory entry
          return zipfile.readEntry();
        }

        if (entry.uncompressedSize > MAX_FILE_SIZE) {
          return fail(
            new Error(
              `file too large: ${name} (${formatMb(entry.uncompressedSize)}, limit ${formatMb(MAX_FILE_SIZE)} per file)`
            )
          );
        }
        bytes += entry.uncompressedSize;
        if (bytes > MAX_TOTAL_UNCOMPRESSED) {
          return fail(
            new Error(
              `zip uncompressed content too large (over the ${formatMb(MAX_TOTAL_UNCOMPRESSED)} limit)`
            )
          );
        }

        zipfile.openReadStream(entry, async (err2, readStream) => {
          if (err2 || !readStream) return fail(err2 ?? new Error("cannot read entry"));
          try {
            await mkdir(target.slice(0, target.lastIndexOf(sep)), { recursive: true });
            files++;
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
          res({ files, bytes });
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
