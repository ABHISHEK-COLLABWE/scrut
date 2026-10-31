import { deflateRawSync } from "node:zlib";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { crc32, SKIP_SEGMENTS as ZIP_SKIP_SEGMENTS } from "../apps/web/src/lib/zip.js";
import { extractZip, preflightZip, preflightZipFile } from "../apps/web/src/lib/pipeline/extract.js";
import { isScannableEntry, SKIP_SEGMENTS } from "../apps/web/src/lib/scan-scope.js";
import { MAX_TOTAL_UNCOMPRESSED, SCRATCH_DISK_BYTES, uncompressedBudget } from "../apps/web/src/lib/zip-limits.js";

/**
 * Hostile-archive regressions.
 *
 * Each case is a zip a developer would never produce: traversal names,
 * symlinks, and headers that promise hundreds of megabytes out of a few
 * bytes. The extractor is the only thing between those bytes and the
 * function's disk and heap, so every check it relies on is pinned here.
 */

const cleanups: string[] = [];

afterEach(async () => {
  await Promise.all(cleanups.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

interface EntrySpec {
  name: string;
  /** Real bytes written into the archive. */
  data?: Buffer;
  /** Value written into the header; defaults to data.length. */
  declaredSize?: number;
  /** Unix mode bits (e.g. 0o120777 for a symlink); 0 means "no mode". */
  mode?: number;
}

/** Minimal zip writer, byte-for-byte, so a test can lie in any header field. */
function makeZip(entries: EntrySpec[]): Buffer {
  const locals: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;

  for (const spec of entries) {
    const data = spec.data ?? Buffer.alloc(0);
    const payload = deflateRawSync(data);
    const name = Buffer.from(spec.name, "utf8");
    const declared = spec.declaredSize ?? data.byteLength;
    const unix = spec.mode !== undefined;
    const madeBy = unix ? (3 << 8) | 20 : 20;
    const external = unix ? ((spec.mode! | 0o100000) << 16) >>> 0 : 0;

    const local = Buffer.alloc(30 + name.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0x21, 12);
    local.writeUInt32LE(crc32(data), 14);
    local.writeUInt32LE(payload.byteLength, 18);
    local.writeUInt32LE(declared, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    name.copy(local, 30);
    locals.push(local, payload);

    const cd = Buffer.alloc(46 + name.length);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(madeBy, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 8);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt16LE(0, 12);
    cd.writeUInt16LE(0x21, 14);
    cd.writeUInt32LE(crc32(data), 16);
    cd.writeUInt32LE(payload.byteLength, 20);
    cd.writeUInt32LE(declared, 24);
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt16LE(0, 34);
    cd.writeUInt16LE(0, 36);
    cd.writeUInt32LE(external, 38);
    cd.writeUInt32LE(offset, 42);
    name.copy(cd, 46);
    central.push(cd);

    offset += local.byteLength + payload.byteLength;
  }

  const centralBuf = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.byteLength, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...locals, centralBuf, eocd]);
}

async function extractToTemp(archive: Buffer): Promise<{ dir: string; out: string }> {
  const dir = await mkdtemp(join(tmpdir(), "lg-hard-"));
  cleanups.push(dir);
  await writeFile(join(dir, "in.zip"), archive);
  const out = join(dir, "out");
  return { dir, out };
}

/** Every file under root, as forward-slash relative paths, sorted. */
async function walk(root: string, prefix = ""): Promise<string[]> {
  const paths: string[] = [];
  for (const dirent of await readdir(join(root, prefix), { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${dirent.name}` : dirent.name;
    if (dirent.isDirectory()) paths.push(...(await walk(root, rel)));
    else paths.push(rel);
  }
  return paths.sort();
}

describe("preflightZip", () => {
  it("accepts an ordinary project and reports its shape", async () => {
    const zip = makeZip([
      { name: "app/src/index.ts", data: Buffer.from("export const x = 1;\n") },
      { name: "app/package.json", data: Buffer.from('{"name":"app"}') },
    ]);
    await expect(preflightZip(zip)).resolves.toEqual({
      entries: 2,
      bytes: Buffer.byteLength("export const x = 1;\n") + Buffer.byteLength('{"name":"app"}'),
      skippedFiles: 0,
      skippedBytes: 0,
    });
  });

  it("refuses an entry that promises far more than it carries", async () => {
    // 64 KB of deflate claiming 10 MB: under the extraction cap, so it is a
    // file the scanner would open — and its per-file ratio gives it away.
    const zip = makeZip([{ name: "bomb.js", data: Buffer.alloc(64 * 1024), declaredSize: 10 * 1024 * 1024 }]);
    await expect(preflightZip(zip)).rejects.toThrow(/compression ratio|expands past/);
  });

  it("refuses a total that outruns the ratio budget even in small pieces", async () => {
    const entries = Array.from({ length: 40 }, (_, i) => ({
      name: `part-${i}.js`,
      data: Buffer.alloc(64 * 1024),
      declaredSize: 7 * 1024 * 1024,
    }));
    await expect(preflightZip(makeZip(entries))).rejects.toThrow();
  });

  it("refuses traversal, absolute, backslash and NUL names", async () => {
    for (const name of ["../escape.txt", "/etc/passwd", "app\\..\\..\\x", "app/\0x"]) {
      await expect(preflightZip(makeZip([{ name, data: Buffer.from("x") }])), name).rejects.toThrow();
    }
  });

  it("refuses a symlink entry", async () => {
    const zip = makeZip([{ name: "link", data: Buffer.from("/etc/passwd"), mode: 0o120777 }]);
    await expect(preflightZip(zip)).rejects.toThrow(/non-regular/);
  });

  it("refuses a path nested past the depth limit", async () => {
    const deep = Array.from({ length: 40 }, (_, i) => `d${i}`).join("/") + "/x.js";
    await expect(preflightZip(makeZip([{ name: deep, data: Buffer.from("x") }]))).rejects.toThrow(
      /nested too deeply/
    );
  });
});

describe("preflightZipFile", () => {
  it("applies the same verdict to an archive that only exists on disk", async () => {
    const { dir } = await extractToTemp(
      makeZip([{ name: "app/index.ts", data: Buffer.from("export const y = 2;\n") }])
    );
    await expect(preflightZipFile(join(dir, "in.zip"))).resolves.toEqual({
      entries: 1,
      bytes: Buffer.byteLength("export const y = 2;\n"),
      skippedFiles: 0,
      skippedBytes: 0,
    });
  });

  it("refuses a bomb read from disk too", async () => {
    const { dir } = await extractToTemp(
      makeZip([{ name: "bomb.js", data: Buffer.alloc(64 * 1024), declaredSize: 10 * 1024 * 1024 }])
    );
    await expect(preflightZipFile(join(dir, "in.zip"))).rejects.toThrow(
      /compression ratio|expands past/
    );
  });
});

describe("the extraction budget knows the scratch disk", () => {
  it("reserves the archive's own bytes out of what extraction may write", () => {
    // zip + tree share /tmp: at 400 MB in, only ~80 MB is left once the
    // 32 MB safety margin is taken.
    const budget = uncompressedBudget(400 * 1024 * 1024, SCRATCH_DISK_BYTES);
    expect(budget).toBeLessThanOrEqual(80 * 1024 * 1024);
    expect(budget).toBeGreaterThan(0);
  });

  it("leaves the configured allowance alone when no scratch cap applies", () => {
    // Self-hosted: the absolute/ratio pair still governs, unchanged.
    expect(uncompressedBudget(150 * 1024 * 1024)).toBe(
      Math.min(MAX_TOTAL_UNCOMPRESSED, 150 * 1024 * 1024 * 50)
    );
  });
});

describe("extractZip hardening", () => {
  it("writes nothing when the archive is a bomb", async () => {
    const zip = makeZip([
      { name: "safe.js", data: Buffer.from("ok") },
      { name: "bomb.js", data: Buffer.alloc(64 * 1024), declaredSize: 10 * 1024 * 1024 },
    ]);
    const { out } = await extractToTemp(zip);
    await expect(extractZip(join(out, "..", "in.zip"), out)).rejects.toThrow(/compression ratio|expands past/);

    // The bomb itself is never opened, and nothing escaped next to the
    // destination. Entries already written are removed by the pipeline's
    // cleanup when the scan fails.
    await expect(readdir(out)).resolves.toEqual(["safe.js"]);
    await expect(readdir(join(out, ".."))).resolves.toEqual(["in.zip", "out"]);
  });

  it("refuses a traversal entry instead of writing it", async () => {
    const zip = makeZip([{ name: "../pwned.txt", data: Buffer.from("x") }]);
    const { out } = await extractToTemp(zip);
    await expect(extractZip(join(out, "..", "in.zip"), out)).rejects.toThrow(
      /unsafe entry path|invalid relative path/
    );
    await expect(readdir(join(out, ".."))).resolves.toEqual(["in.zip", "out"]);
  });

  it("refuses an entry that carries more bytes than its header declares", async () => {
    // The header under-promises: preflight charges 10 bytes and sees a sane
    // ratio, so only the streaming layer can catch the 4 KiB that actually
    // arrive. yauzl's size validator normally fires first; byteCap in
    // extract.ts is the local counter behind it, so either message is a
    // refusal. Neither layer may let the bytes reach the disk.
    const zip = makeZip([
      { name: "liar.js", data: Buffer.alloc(4096, 0x41), declaredSize: 10 },
    ]);
    const { out } = await extractToTemp(zip);
    await expect(extractZip(join(out, "..", "in.zip"), out)).rejects.toThrow(
      /larger than its header declares|too many bytes in the stream/
    );
  });

  it("still extracts a normal project", async () => {
    const zip = makeZip([
      { name: "app/server.js", data: Buffer.from("console.log(1)\n") },
      { name: "app/.env", data: Buffer.from("A=1\n") },
    ]);
    const { out } = await extractToTemp(zip);
    const result = await extractZip(join(out, "..", "in.zip"), out);
    expect(result.files).toBe(2);
    await expect(readdir(join(out, "app"))).resolves.toEqual([".env", "server.js"]);
  });
});

describe("selective extraction", () => {
  it("writes only entries a scanner can read", async () => {
    const zip = makeZip([
      { name: "app/src/main.ts", data: Buffer.from("export const ok = true;\n") },
      { name: "app/node_modules/left-pad/index.js", data: Buffer.from("module.exports = 1") },
      { name: "app/dist/bundle.js", data: Buffer.from("var bundled = 1;") },
      { name: "app/.git/config", data: Buffer.from("[core]") },
      { name: "app/public/logo.png", data: Buffer.from("89504e47") },
      { name: "app/public/app.min.js", data: Buffer.from("var a=1;") },
      { name: "app/public/app.js.map", data: Buffer.from("{}") },
      { name: "app/public/font.woff2", data: Buffer.from("wOF2") },
    ]);
    const { out } = await extractToTemp(zip);
    const result = await extractZip(join(out, "..", "in.zip"), out);

    expect(result.files).toBe(1);
    expect(result.skippedFiles).toBe(7);
    await expect(walk(out)).resolves.toEqual(["app/src/main.ts"]);
  });

  it("skips an entry over the per-file scan cap instead of refusing the archive", async () => {
    // 17 MB of .json is not a bomb (stored 1:1), and no scanner reads past
    // 4 MB of a file anyway — so it is skipped, not charged to the budget.
    // The size check runs before the ratio check, deliberately.
    const zip = makeZip([
      { name: "app/src/index.ts", data: Buffer.from("export {};\n") },
      { name: "app/package-lock.json", data: Buffer.alloc(17 * 1024 * 1024) },
    ]);
    const { out } = await extractToTemp(zip);
    const result = await extractZip(join(out, "..", "in.zip"), out);

    expect(result.files).toBe(1);
    expect(result.skippedFiles).toBe(1);
    expect(result.skippedBytes).toBe(17 * 1024 * 1024);
    await expect(walk(out)).resolves.toEqual(["app/src/index.ts"]);
  });

  it("does not charge skipped bytes to the disk budget", async () => {
    // 40 MB of zeros is over the 16 MB scan cap, so it is skipped — and a
    // skipped entry must not count against the 32 MB ratio floor either, or
    // this tiny archive would be refused as if it were a bomb.
    const zip = makeZip([
      { name: "app/src/index.ts", data: Buffer.from("export {};\n") },
      { name: "app/package-lock.json", data: Buffer.alloc(40 * 1024 * 1024) },
    ]);
    const { out } = await extractToTemp(zip);
    const result = await extractZip(join(out, "..", "in.zip"), out);

    expect(result.files).toBe(1);
    expect(result.skippedFiles).toBe(1);
  });

  it("reports zero scannable entries for an all-assets archive", async () => {
    const zip = makeZip([
      { name: "site/logo.png", data: Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
      { name: "site/node_modules/x/index.js", data: Buffer.from("x") },
    ]);
    await expect(preflightZip(zip)).resolves.toEqual({
      entries: 0,
      bytes: 0,
      skippedFiles: 2,
      skippedBytes: 5,
    });
  });
});

describe("isScannableEntry", () => {
  const MAX = 16 * 1024 * 1024;

  it("keeps source and text formats the scanners can parse", () => {
    expect(isScannableEntry("src/app.ts", 100, MAX)).toBe(true);
    expect(isScannableEntry("public/logo.svg", 100, MAX)).toBe(true);
    expect(isScannableEntry("app/package-lock.json", 100, MAX)).toBe(true);
  });

  it("turns away dependencies, build output, media and generated bundles", () => {
    expect(isScannableEntry("app/node_modules/x/index.js", 100, MAX)).toBe(false);
    expect(isScannableEntry("app/dist/main.js", 100, MAX)).toBe(false);
    expect(isScannableEntry("public/logo.png", 100, MAX)).toBe(false);
    expect(isScannableEntry("public/font.woff2", 100, MAX)).toBe(false);
    expect(isScannableEntry("public/app.min.js", 100, MAX)).toBe(false);
    expect(isScannableEntry("public/app.js.map", 100, MAX)).toBe(false);
    expect(isScannableEntry("app/huge.json", MAX + 1, MAX)).toBe(false);
  });
});

describe("one scope list for the packer and the extractor", () => {
  it("zip.ts re-exports the list scan-scope.ts owns", () => {
    // They used to disagree — the packer skipped node_modules, the extractor
    // wrote everything — so a folder upload and a zip of the same folder
    // produced different trees on disk.
    expect(ZIP_SKIP_SEGMENTS).toBe(SKIP_SEGMENTS);
  });
});
