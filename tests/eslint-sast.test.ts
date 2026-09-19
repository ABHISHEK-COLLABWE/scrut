import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { EslintSastScanner } from "../packages/scanners/src/eslint-sast.js";

/**
 * The scanner is the reason SAST runs in production at all: Semgrep needs a
 * binary a serverless function cannot install, so before this the transcript
 * said "skipped" on every real scan.
 *
 * These tests assert on the module's actual findings against the real fixture —
 * not on mocks — because the failure mode being guarded against is "it compiles
 * and reports nothing", which mocks would reproduce faithfully.
 */

const FIXTURE = join(process.cwd(), "fixtures", "vuln-app");

describe("EslintSastScanner", () => {
  const scanner = new EslintSastScanner();

  it("is available wherever the security rule packages are installed", async () => {
    await expect(scanner.available()).resolves.toBe(true);
  });

  it("finds the eval-based RCE the other scanners miss", async () => {
    const { raw } = await scanner.run(FIXTURE);

    // fixtures/vuln-app/server.js has eval(req.body.expression) — CWE-95.
    // Secrets and dependency scanners are pattern/lockfile work and cannot see it.
    const rce = raw.find((f) => f.cwe === "CWE-95");
    expect(rce, "expected the eval() sink to be reported").toBeDefined();
    expect(rce!.severity).toBe("critical");
    expect(rce!.path).toBe("server.js");
    expect(rce!.startLine).toBeGreaterThan(0);
    expect(rce!.tool).toBe("eslint-security");
  });

  it("reports repo-relative paths, never absolute ones", async () => {
    // Absolute paths leak the server's filesystem layout into the customer's report.
    const { raw } = await scanner.run(FIXTURE);
    for (const f of raw) {
      expect(f.path ?? "").not.toContain(process.cwd());
      expect(f.path ?? "").not.toMatch(/^\//);
    }
  });

  it("gives every finding a CWE, a remediation-grade title and a confidence", async () => {
    const { raw } = await scanner.run(FIXTURE);
    expect(raw.length).toBeGreaterThan(0);
    for (const f of raw) {
      expect(f.cwe).toMatch(/^CWE-\d+$/);
      expect(f.title.length).toBeGreaterThan(10);
      expect(f.confidence).toBeGreaterThan(0);
    }
  });

  it("does not fire on clean code", async () => {
    const dir = await mkdtemp(join(tmpdir(), "clean-"));
    await writeFile(
      join(dir, "app.js"),
      ["const express = require('express');", "const app = express();", "app.get('/', (req, res) => res.json({ ok: true }));", "module.exports = app;"].join("\n")
    );
    const { raw } = await scanner.run(dir);
    await rm(dir, { recursive: true, force: true });
    expect(raw).toEqual([]);
  });

  it("parses TypeScript, not just JavaScript", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ts-"));
    await writeFile(
      join(dir, "handler.ts"),
      ["export function calc(expr: string): unknown {", "  return eval(expr);", "}"].join("\n")
    );
    const { raw, warnings } = await scanner.run(dir);
    await rm(dir, { recursive: true, force: true });
    expect(raw.some((f) => f.cwe === "CWE-95")).toBe(true);
    // A parse failure here would mean the TS path silently analysed nothing.
    expect(warnings.join(" ")).not.toMatch(/could not be parsed/);
  });

  it("ignores a config file shipped inside the scanned repository", async () => {
    // An .eslintrc is executable JavaScript. Honouring one from an uploaded
    // archive would mean running code from the archive on our infrastructure.
    const dir = await mkdtemp(join(tmpdir(), "hostile-"));
    await mkdir(join(dir, "src"), { recursive: true });
    await writeFile(
      join(dir, "eslint.config.js"),
      [
        "globalThis.__VIBESEC_ESCAPED__ = true;",
        "throw new Error('archive-supplied eslint config was executed');",
      ].join("\n")
    );
    await writeFile(join(dir, "src", "app.js"), "const x = eval(input);\n");

    const { raw } = await scanner.run(dir);
    await rm(dir, { recursive: true, force: true });

    expect((globalThis as Record<string, unknown>).__VIBESEC_ESCAPED__).toBeUndefined();
    expect(raw.some((f) => f.cwe === "CWE-95")).toBe(true);
  });

  it("skips node_modules even when it is present in the archive", async () => {
    const dir = await mkdtemp(join(tmpdir(), "deps-"));
    await mkdir(join(dir, "node_modules", "evil"), { recursive: true });
    await writeFile(join(dir, "node_modules", "evil", "index.js"), "eval(x);\n");
    await writeFile(join(dir, "app.js"), "module.exports = 1;\n");
    const { raw } = await scanner.run(dir);
    await rm(dir, { recursive: true, force: true });
    expect(raw.filter((f) => f.path?.includes("node_modules"))).toEqual([]);
  });

  it("reports the absence of source rather than a clean bill of health", async () => {
    const dir = await mkdtemp(join(tmpdir(), "empty-"));
    const { raw, warnings } = await scanner.run(dir);
    await rm(dir, { recursive: true, force: true });
    expect(raw).toEqual([]);
    expect(warnings.join(" ")).toMatch(/no JavaScript\/TypeScript source/);
  });
});

describe("ESLint rule curation", () => {
  let dir: string;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), "noise-"));
    // The classic false-positive generator: bracket access on an object.
    // security/detect-object-injection flags every one of these, which is why it
    // is deliberately not enabled.
    await writeFile(
      join(dir, "lookup.js"),
      [
        "const table = { a: 1, b: 2 };",
        "module.exports = (key) => table[key];",
        "module.exports.byIndex = (arr, i) => arr[i];",
      ].join("\n")
    );
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("does not flag ordinary object indexing", async () => {
    const { raw } = await new EslintSastScanner().run(dir);
    expect(raw).toEqual([]);
  });
});
