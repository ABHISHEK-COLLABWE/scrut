import { deflateRawSync } from "node:zlib";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { crc32 } from "../apps/web/src/lib/zip.js";
import { extractZip, preflightZip } from "../apps/web/src/lib/pipeline/extract.js";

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

describe("preflightZip", () => {
  it("accepts an ordinary project and reports its shape", async () => {
    const zip = makeZip([
      { name: "app/src/index.ts", data: Buffer.from("export const x = 1;\n") },
      { name: "app/package.json", data: Buffer.from('{"name":"app"}') },
    ]);
    await expect(preflightZip(zip)).resolves.toEqual({
      entries: 2,
      bytes: Buffer.byteLength("export const x = 1;\n") + Buffer.byteLength('{"name":"app"}'),
    });
  });

  it("refuses an entry that promises far more than it carries", async () => {
    // ~20 bytes of deflate claiming 200 MB: the classic single-file bomb.
    const zip = makeZip([{ name: "bomb.js", data: Buffer.alloc(64 * 1024), declaredSize: 200 * 1024 * 1024 }]);
    await expect(preflightZip(zip)).rejects.toThrow(/compression ratio|expands past/);
  });

  it("refuses a total that outruns the ratio budget even in small pieces", async () => {
    const entries = Array.from({ length: 40 }, (_, i) => ({
      name: `part-${i}.bin`,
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

describe("extractZip hardening", () => {
  it("writes nothing when the archive is a bomb", async () => {
    const zip = makeZip([
      { name: "safe.js", data: Buffer.from("ok") },
      { name: "bomb.bin", data: Buffer.alloc(64 * 1024), declaredSize: 240 * 1024 * 1024 },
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
