import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  GENERIC_FAILURE_LINE,
  UserSafeError,
  userSafeFailureLine,
} from "../apps/web/src/lib/failure.js";

/**
 * The transcript and the scan's `error` field are USER-FACING SURFACES. The
 * pipeline used to persist and broadcast raw `err.message` text, and scanner
 * matchers handed `String(err)` straight into the same field — leaking server
 * paths, signed storage URLs and stack fragments into a report the owner (and
 * the AI panel) can read. The contract fixed here:
 *
 *   1. Errors the pipeline authors carry a user-safe line explicitly
 *      (UserSafeError); everything unknown degrades to one canned line.
 *   2. The raw diagnosis stays in the operator console, never in the row.
 *   3. No production file below the routes throws a bare `new Error(...)` —
 *      authored messages must be marked safe at the throw site.
 */

const pipeline = readFileSync(
  new URL("../apps/web/src/lib/pipeline/index.ts", import.meta.url),
  "utf8"
);
const scanners = readFileSync(
  new URL("../packages/scanners/src/index.ts", import.meta.url),
  "utf8"
);
const urlTarget = readFileSync(
  new URL("../apps/web/src/lib/url-target.ts", import.meta.url),
  "utf8"
);
const extract = readFileSync(
  new URL("../apps/web/src/lib/pipeline/extract.ts", import.meta.url),
  "utf8"
);

describe("userSafeFailureLine", () => {
  it("passes an authored failure line through verbatim", () => {
    const err = new UserSafeError(
      "Target did not answer — is the URL public and up?"
    );
    expect(userSafeFailureLine(err)).toBe(
      "Target did not answer — is the URL public and up?"
    );
  });

  it("degrades an unknown internal error to the canned line", () => {
    const err = new Error(
      "ENOENT: no such file or directory, open '/srv/secret-path/workdir'.zip"
    );
    const line = userSafeFailureLine(err);
    expect(line).toBe(GENERIC_FAILURE_LINE);
    expect(line).not.toContain("ENOENT");
    expect(line).not.toContain("secret-path");
  });

  it("handles non-Error values thrown across a dependency", () => {
    expect(userSafeFailureLine("raw string reject")).toBe(GENERIC_FAILURE_LINE);
    expect(userSafeFailureLine(undefined)).toBe(GENERIC_FAILURE_LINE);
    expect(userSafeFailureLine({ code: "ECONNREFUSED" })).toBe(
      GENERIC_FAILURE_LINE
    );
  });

  it("stays an Error subclass, so existing catches that read .message keep working", () => {
    expect(new UserSafeError("x")).toBeInstanceOf(Error);
    expect(new UserSafeError("x").message).toBe("x");
  });
});

describe("pipeline failure path scrub", () => {
  it("persists the SAFE line to the scan row, never raw err.message", () => {
    expect(pipeline).toContain("error: safe.slice(0, 500)");
    expect(pipeline).not.toContain("error: message.slice(0, 500)");
  });

  it("broadcasts the SAFE line to the transcript, never raw interpolation", () => {
    expect(pipeline).toContain("Scan failed: ${safe}");
    expect(pipeline).not.toContain("Scan failed: ${message");
  });

  it("keeps the raw diagnosis in the operator console only", () => {
    expect(pipeline).toContain("console.error(`[scan ${scanId}] failed:`");
  });

  it("authored failures are marked safe at every throw site", () => {
    // No site may leak an unmarked throw. The count is allowed to grow as
    // new authored failures are added; the invariant is that every bare Error
    // is replaced by a typed, safe one.
    expect(pipeline).not.toMatch(/throw new Error\(/);
    expect((pipeline.match(/throw new UserSafeError\(/g)?.length ?? 0)).toBeGreaterThanOrEqual(9);
  });

  it("scrubs the advisory warn paths (presence audit, live DAST) too", () => {
    expect(pipeline).not.toContain("String(err).slice(0, 120)");
    expect(pipeline).toContain(
      "Presence audit failed (non-fatal) — continuing without it"
    );
    expect(pipeline).toContain(
      "Live DAST could not run — continuing with static analysis"
    );
  });
});

describe("scanner warnings scrub", () => {
  it("never hands raw error text into the warnings list", () => {
    expect(scanners).not.toMatch(/warnings\.push\([^)]*String\(err\)/);
    expect(scanners).toContain("failed this run and was skipped");
  });

  it("logs the failing scanner to the operator console instead", () => {
    expect(scanners).toContain("console.error(`[scanner] ${scanner.name} failed`");
  });
});

describe("url-target authored messages are marked safe", () => {
  it("throws only UserSafeError — the messages are all operator-written", () => {
    expect(urlTarget).not.toMatch(/throw new Error\(/);
    expect(urlTarget.match(/throw new UserSafeError\(/g)?.length).toBe(7);
  });
});

describe("extract layout failure is scrubbed", () => {
  it("throws the safe line and keeps the path in the operator log", () => {
    // The throw must not carry the path; console.warn may — that is the
    // operator surface this module's contract reserves for it.
    expect(extract).not.toMatch(/throw new Error\(/);
    expect(extract).toContain(
      "the extracted project layout was incomplete — start the scan again"
    );
    expect(extract).toMatch(/\[extract\] missing directory: \$\{p\}/);
  });
});
