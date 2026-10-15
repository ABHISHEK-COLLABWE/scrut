import { describe, expect, it } from "vitest";
import { isPrivateHostname, validateTargetUrl } from "../apps/web/src/lib/url-target";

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
