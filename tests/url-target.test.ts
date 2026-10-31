import { describe, expect, it } from "vitest";
import {
  assertPublicHost,
  isPrivateHostname,
  validateTargetUrl,
} from "../apps/web/src/lib/url-target";

/**
 * The URL guard is a trust boundary: a private address that slipped through
 * would make the attack loop probe our own infrastructure. These are the
 * cases that must never pass.
 */
describe("url-target SSRF guard", () => {
  it("accepts public http(s) URLs", () => {
    expect(validateTargetUrl("https://example.com/app").hostname).toBe("example.com");
    expect(validateTargetUrl("http://my-app.vercel.app").protocol).toBe("http:");
  });

  it("rejects non-http schemes, garbage, and private hosts", () => {
    expect(() => validateTargetUrl("ftp://example.com")).toThrow();
    expect(() => validateTargetUrl("not a url")).toThrow();
    for (const bad of [
      "http://localhost:3000",
      "http://127.0.0.1",
      "http://10.0.0.9",
      "http://192.168.1.4",
      "http://169.254.169.254",
      "http://db.internal",
      "http://printer.local",
      "http://[::1]:8080",
    ]) {
      expect(() => validateTargetUrl(bad), bad).toThrow(/public/i);
    }
  });

  it("isPrivateHostname matches the denylist exactly", () => {
    expect(isPrivateHostname("localhost")).toBe(true);
    expect(isPrivateHostname("metadata.google.internal")).toBe(true);
    expect(isPrivateHostname("example.com")).toBe(false);
  });
});

/**
 * A hostname is only half the check: `attacker.example` is public text that can
 * resolve to 10.0.0.5. The resolver is injected here so the test never depends
 * on what DNS says today.
 */
describe("assertPublicHost", () => {
  it("refuses a public name that resolves to a private address", async () => {
    await expect(
      assertPublicHost("internal.example.com", async () => [{ address: "10.0.0.5" }])
    ).rejects.toThrow(/public/i);
  });

  it("refuses when ANY answer is private — round-robin is not a bypass", async () => {
    await expect(
      assertPublicHost("mixed.example.com", async () => [
        { address: "93.184.216.34" },
        { address: "::1" },
      ])
    ).rejects.toThrow(/public/i);
  });

  it("refuses an empty answer: nothing to vouch for the host", async () => {
    await expect(assertPublicHost("empty.example.com", async () => [])).rejects.toThrow(/public/i);
  });

  it("refuses a literal private host without asking DNS", async () => {
    let asked = false;
    await expect(
      assertPublicHost("127.0.0.1", async () => {
        asked = true;
        return [];
      })
    ).rejects.toThrow(/public/i);
    expect(asked).toBe(false);
  });

  it("surfaces a lookup failure as an honest message", async () => {
    await expect(
      assertPublicHost("gone.example.com", async () => {
        throw new Error("ENOTFOUND");
      })
    ).rejects.toThrow(/could not be resolved/i);
  });

  it("accepts a name whose answers are all public", async () => {
    await expect(
      assertPublicHost("example.com", async () => [{ address: "93.184.216.34" }])
    ).resolves.toBeUndefined();
  });
});
