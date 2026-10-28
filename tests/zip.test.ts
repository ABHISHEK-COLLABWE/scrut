import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildZip, safeEntryPath, shouldSkipPath, topFolderName, ZipError } from "../apps/web/src/lib/zip.js";
import { extractZip } from "../apps/web/src/lib/pipeline/extract.js";
import { MAX_ENTRIES, MAX_FILE_SIZE, MAX_TOTAL_UNCOMPRESSED } from "../apps/web/src/lib/zip-limits.js";

const cleanups: string[] = [];

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function extract(archive: Buffer): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "lg-zip-"));
  cleanups.push(dir);
  const zipPath = join(dir, "in.zip");
  const { writeFile } = await import("node:fs/promises");
  await writeFile(zipPath, archive);
  const out = join(dir, "out");
  await extractZip(zipPath, out);
  return out;
}

describe("safeEntryPath", () => {
  it("normalises windows separators and leading slashes", () => {
    expect(safeEntryPath("my-app\\src\\index.ts")).toBe("my-app/src/index.ts");
    expect(safeEntryPath("/my-app/src/index.ts")).toBe("my-app/src/index.ts");
  });

  it("rejects traversal, absolute drives, directories and empties", () => {
    expect(safeEntryPath("../secrets/.env")).toBeNull();
    expect(safeEntryPath("app/../../etc/passwd")).toBeNull();
    expect(safeEntryPath("C:/Windows/system32")).toBeNull();
    expect(safeEntryPath("src/")).toBeNull();
    expect(safeEntryPath("")).toBeNull();
  });
});

describe("shouldSkipPath", () => {
  it("skips dependency and build directories at any depth", () => {
    expect(shouldSkipPath("app/node_modules/left-pad/index.js")).toBe(true);
    expect(shouldSkipPath(".git/config")).toBe(true);
    expect(shouldSkipPath("packages/web/.next/server.js")).toBe(true);
  });

  it("keeps real source", () => {
    expect(shouldSkipPath("src/app/api/scan/route.ts")).toBe(false);
  });
});

describe("topFolderName", () => {
  it("uses the shared root folder as the project name", () => {
    expect(topFolderName(["my-app/src/a.ts", "my-app/package.json"])).toBe("my-app");
  });

  it("returns null when files do not share one folder", () => {
    expect(topFolderName(["src/a.ts", "other/b.ts"])).toBeNull();
  });
});

describe("buildZip", () => {
  it("produces an archive our own extractor can read back byte for byte", async () => {
    const index = Buffer.from("export const x = 1;\n");
    const env = Buffer.from("AWS_SECRET_ACCESS_KEY=abc\n");

    const { archive, fileCount } = buildZip([
      { path: "my-app/src/index.ts", data: index },
      { path: "my-app/.env", data: env },
    ]);

    expect(fileCount).toBe(2);
    const out = await extract(archive);
    expect(Buffer.from(await readFile(join(out, "my-app/src/index.ts")))).toEqual(index);
    expect(Buffer.from(await readFile(join(out, "my-app/.env")))).toEqual(env);
  });

  it("handles files that do not compress and paths that do", async () => {
    // Random bytes defeat deflate (stored); repeated text compresses (deflated).
    const random = Buffer.from(Array.from({ length: 4096 }, () => Math.floor(Math.random() * 256)));
    const repeated = Buffer.from("const a = 1;\n".repeat(2000));

    const { archive } = buildZip([
      { path: "p/random.bin", data: random },
      { path: "p/repeated.js", data: repeated },
    ]);
    // Compression must actually be doing something on the repetitive file.
    expect(archive.byteLength).toBeLessThan(random.byteLength + repeated.byteLength);

    const out = await extract(archive);
    expect(Buffer.from(await readFile(join(out, "p/random.bin")))).toEqual(random);
    expect(Buffer.from(await readFile(join(out, "p/repeated.js")))).toEqual(repeated);
  });

  it("drops node_modules, traversal entries and duplicates silently", async () => {
    const { archive, fileCount } = buildZip([
      { path: "app/node_modules/left-pad/index.js", data: Buffer.from("junk") },
      { path: "../escape.txt", data: Buffer.from("nope") },
      { path: "app/src/a.ts", data: Buffer.from("a") },
      { path: "app/src/a.ts", data: Buffer.from("a again") },
    ]);

    expect(fileCount).toBe(1);
    const out = await extract(archive);
    expect(await readFile(join(out, "app/src/a.ts"), "utf8")).toBe("a");
  });

  it("refuses an upload with nothing scannable in it", () => {
    expect(() => buildZip([{ path: "app/node_modules/x/y.js", data: Buffer.from("junk") }])).toThrow(
      ZipError
    );
  });

  it("refuses a file over the per-file ceiling", () => {
    const huge = Buffer.alloc(MAX_FILE_SIZE + 1);
    expect(() => buildZip([{ path: "app/big.bin", data: huge }])).toThrow(/larger than/);
  });

  it("packs a file the old 10 MB per-file ceiling used to reject", () => {
    // A 116 MB project upload was accepted by the route and then refused here,
    // which is what surfaced as a scan that "cannot extract". Random bytes so
    // the file is incompressible: a block of zeros this size would (correctly)
    // trip the decompression-bomb ratio instead.
    const chunk = randomBytes(12 * 1024 * 1024);
    const { fileCount } = buildZip([{ path: "app/assets/blob.bin", data: chunk }]);
    expect(fileCount).toBe(1);
  });

  it("refuses to pack a file whose expansion looks like a bomb", () => {
    // Our own extractor rejects this ratio, so packing it would hand the
    // scanner an archive it must then refuse.
    const zeros = Buffer.alloc(12 * 1024 * 1024);
    expect(() => buildZip([{ path: "app/assets/zeros.bin", data: zeros }])).toThrow(
      /decompression bomb/
    );
  });
});

describe("zip limits", () => {
  it("scale with the upload ceiling instead of capping a fraction of it", () => {
    // Regression guard: the ceilings were once hardcoded at 10 MB / 100 MB
    // while the route accepted MAX_UPLOAD_MB (500 by default), so a perfectly
    // ordinary project could be uploaded, stored, and then refused as a bomb.
    expect(MAX_TOTAL_UNCOMPRESSED).toBeGreaterThan(100 * 1024 * 1024);
    expect(MAX_FILE_SIZE).toBeGreaterThan(10 * 1024 * 1024);
  });

  it("keep packer and extractor on the same numbers", () => {
    // The packer capped at 2000 entries while the extractor allowed 8000, so
    // the same project could pass one path and fail the other.
    expect(MAX_ENTRIES).toBeGreaterThanOrEqual(8_000);
  });
});

describe("extractZip", () => {
  it("accepts a relative destination directory", async () => {
    // Regression: the containment check compared an absolute resolved path
    // against a relative destDir, so with UPLOAD_DIR=./data/uploads every
    // entry looked like it escaped and every scan failed.
    const { writeFile } = await import("node:fs/promises");
    const relative = join(".freebuff", `extract-test-${Date.now()}`);
    cleanups.push(relative);

    const { archive } = buildZip([{ path: "app/server.js", data: Buffer.from("ok") }]);
    await writeFile(join(relative, "in.zip"), archive).catch(async () => {
      const { mkdir } = await import("node:fs/promises");
      await mkdir(relative, { recursive: true });
      await writeFile(join(relative, "in.zip"), archive);
    });

    const { files } = await extractZip(join(relative, "in.zip"), join(relative, "out"));
    expect(files).toBe(1);
  });
});
