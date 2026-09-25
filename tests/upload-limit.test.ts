import { describe, expect, it } from "vitest";
import { effectiveUploadMb, exceedsLimit, oversizeMessage } from "../apps/web/src/lib/upload-limit.js";

describe("effectiveUploadMb", () => {
  it("caps the configured limit at the platform body ceiling on Vercel", () => {
    // MAX_UPLOAD_MB=20 in the dashboard must not advertise a limit the
    // platform rejects at 4.5 MB — that trade is what produced the fake
    // "network error".
    expect(effectiveUploadMb(20, true)).toBe(4.5);
    expect(effectiveUploadMb(4, true)).toBe(4);
    expect(effectiveUploadMb(undefined, true)).toBe(4);
  });

  it("ignores the platform cap off-serverless (self-hosted, local dev)", () => {
    expect(effectiveUploadMb(20, false)).toBe(20);
    expect(effectiveUploadMb(undefined, false)).toBe(4);
  });

  it("falls back to 4 for a missing or nonsense configuration", () => {
    expect(effectiveUploadMb(undefined, true)).toBe(4);
    expect(effectiveUploadMb(0, true)).toBe(4);
    expect(effectiveUploadMb(-3, true)).toBe(4);
    expect(effectiveUploadMb(NaN, false)).toBe(4);
  });
});

describe("exceedsLimit", () => {
  it("compares bytes against the MB limit", () => {
    expect(exceedsLimit(4 * 1024 * 1024, 4)).toBe(false);
    expect(exceedsLimit(4 * 1024 * 1024 + 1, 4)).toBe(true);
    expect(exceedsLimit(0, 4)).toBe(false);
  });
});

describe("oversizeMessage", () => {
  it("names the file, its size, the limit and the usual fix", () => {
    const msg = oversizeMessage(25.5 * 1024 * 1024, 4, "snap-pdf-main.zip");
    expect(msg).toContain('"snap-pdf-main.zip" is 25.5 MB');
    expect(msg).toContain("up to 4 MB");
    expect(msg).toContain("node_modules");
  });

  it("works without a file name", () => {
    expect(oversizeMessage(6 * 1024 * 1024, 4)).toContain("that upload is 6.0 MB");
  });
});
