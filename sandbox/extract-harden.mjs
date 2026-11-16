/**
 * RepoRadared zip extraction for the sandbox worker.
 *
 * Mirrors the production extractor's guarantees (apps/web/src/lib/pipeline/extract.ts):
 * zip-slip rejection, entry-count and size bombs, no symlinks. Kept as a tiny
 * separate module so the sandbox image needs only `yauzl` as a dependency and
 * the production extractor stays the single source of policy truth — the test
 * suite runs against both.
 */
import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import { pipeline } from "node:stream/promises";
import { join, resolve, sep } from "node:path";

const MAX_ENTRIES = 2_000;
const MAX_TOTAL_UNCOMPRESSED = 100 * 1024 * 1024;
const MAX_FILE_SIZE = 10 * 1024 * 1024;

export async function extractZip(zipPath, destDir) {
  const destRoot = resolve(destDir);
  const yauzl = await import("yauzl");
  await mkdir(destRoot, { recursive: true });

  return new Promise((res, rej) => {
    yauzl.open(zipPath, { lazyEntries: true, autoClose: true }, (err, zipfile) => {
      if (err || !zipfile) return rej(err ?? new Error("cannot open zip"));
      if (zipfile.entryCount > MAX_ENTRIES) {
        return rej(new Error(`zip has too many entries (${zipfile.entryCount})`));
      }

      let files = 0;
      let bytes = 0;
      let closed = false;
      const fail = (e) => {
        if (!closed) {
          closed = true;
          zipfile.close();
          rej(e);
        }
      };

      zipfile.readEntry();
      zipfile.on("entry", (entry) => {
        if (closed) return;
        const name = entry.fileName;
        if (name.startsWith("/") || name.includes("..") || /^[a-zA-Z]:/.test(name)) {
          return fail(new Error(`unsafe entry path: ${name}`));
        }
        const target = resolve(destRoot, name);
        if (target !== destRoot && !target.startsWith(destRoot + sep)) {
          return fail(new Error(`entry escapes destination: ${name}`));
        }
        if (name.endsWith("/")) return zipfile.readEntry();
        if (entry.uncompressedSize > MAX_FILE_SIZE) {
          return fail(new Error(`file too large: ${name}`));
        }
        bytes += entry.uncompressedSize;
        if (bytes > MAX_TOTAL_UNCOMPRESSED) return fail(new Error("zip content too large"));

        zipfile.openReadStream(entry, async (err2, readStream) => {
          if (err2 || !readStream) return fail(err2 ?? new Error("cannot read entry"));
          try {
            await mkdir(target.slice(0, target.lastIndexOf(sep)), { recursive: true });
            files++;
            await pipeline(readStream, createWriteStream(target));
            zipfile.readEntry();
          } catch (e) {
            fail(e);
          }
        });
      });
      zipfile.on("end", () => {
        if (!closed) {
          closed = true;
          res({ files, bytes });
        }
      });
      zipfile.on("error", fail);
    });
  });
}
