import { afterEach, describe, expect, it, vi } from "vitest";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * The advertised upload cap and the enforced one are the same number, by
 * construction: every surface that quotes a size reads it from
 * lib/upload-limit's `advertisedUploadMb()` — the same knob (`MAX_UPLOAD_MB`)
 * the scan routes enforce. A previous version hardcopied "150 MB" into the
 * product page, llms.txt and the legal documents while the server enforced
 * its own default of 500 MB; that drift is now a forbidden state, asserted
 * here against the sources themselves.
 */

const { advertisedUploadMb } = await import("../apps/web/src/lib/upload-limit.js");

/** Sources are read from the workspace root (vitest's CWD), like eslint-sast. */
const read = (path: string) => readFile(join(process.cwd(), path), "utf8");

// Hoisted mock: seo.ts (+ the llms route) import billing for the yearly-plan
// switch; nothing under test needs a real billing read.
vi.mock("@/lib/billing", () => ({ yearlyPlanAvailable: () => false }));

const driftSurfaces = [
  ["llms.txt route", "apps/web/src/app/llms.txt/route.ts"],
  ["product page", "apps/web/src/app/product/page.tsx"],
  ["privacy policy", "apps/web/src/lib/legal/content/essential.ts"],
  ["service limits", "apps/web/src/lib/legal/content/high.ts"],
] as const;

afterEach(() => {
  delete process.env.MAX_UPLOAD_MB;
});

describe("advertisedUploadMb — one cap, enforced and quoted", () => {
  it("defaults to the same 500 MB the routes accept without the knob", () => {
    expect(advertisedUploadMb()).toBe(500);
  });

  it("follows MAX_UPLOAD_MB, so tuning the knob re-teaches every surface at once", () => {
    process.env.MAX_UPLOAD_MB = "150";
    expect(advertisedUploadMb()).toBe(150);
  });

  it("refuses to advertise nonsense the routes would not enforce", () => {
    process.env.MAX_UPLOAD_MB = "abc";
    expect(advertisedUploadMb()).toBe(500);
    process.env.MAX_UPLOAD_MB = "0";
    expect(advertisedUploadMb()).toBe(500);
  });
});

describe("no surface may hardcode the cap again", () => {
  it.each(driftSurfaces)("%s contains no stale 150 MB literal", async (_n, path) => {
    const source = await read(path);
    expect(source).not.toMatch(/up to 150 MB/);
  });

  it.each(driftSurfaces)("%s reads the shared module instead", async (_n, path) => {
    const source = await read(path);
    expect(source).toContain("advertisedUploadMb");
  });
});

describe("llms.txt renders the enforced cap", () => {
  it("prints the cap the routes enforce — default", async () => {
    delete process.env.MAX_UPLOAD_MB;
    const route = await import("../apps/web/src/app/llms.txt/route.js");
    const text = await (await route.GET()).text();
    expect(text).toContain("up to 500 MB");
    expect(text).not.toContain("up to 150 MB");
  });

  it("tracks the knob when it is set", async () => {
    const route = await import("../apps/web/src/app/llms.txt/route.js");
    process.env.MAX_UPLOAD_MB = "150";
    const text = await (await route.GET()).text();
    expect(text).toContain("up to 150 MB");
  });
});
