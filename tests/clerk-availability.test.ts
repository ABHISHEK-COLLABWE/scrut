import { describe, expect, it } from "vitest";
import {
  hasClerkSessionCookie,
  isClerkFailure,
} from "../apps/web/src/lib/clerk-availability.js";

describe("hasClerkSessionCookie", () => {
  it("flags a signed-in Clerk client marker or session cookie", () => {
    expect(hasClerkSessionCookie("__client_uat=1730000000")).toBe(true);
    expect(hasClerkSessionCookie("other=1; __client_uat=1730000000; x=y")).toBe(true);
    expect(hasClerkSessionCookie("__session=eyJhbGciOiJIUzI1NiJ9.payload.sig")).toBe(true);
  });

  it("stays false for signed-out or unrelated cookies", () => {
    expect(hasClerkSessionCookie("")).toBe(false);
    expect(hasClerkSessionCookie("__client_uat=0")).toBe(false);
    expect(hasClerkSessionCookie("theme=dark; __client_uat=0; consent=1")).toBe(false);
    expect(hasClerkSessionCookie("__session=")).toBe(false);
    expect(hasClerkSessionCookie("my__session=value")).toBe(false);
  });
});

/**
 * The boundary's one dangerous property: it must claim Clerk-availability
 * failures and nothing else. Swallowing an unrelated render error would turn
 * a real bug into a "your connection dropped" card.
 */
describe("isClerkFailure", () => {
  it("claims the bundle-load failure the SDK raises", () => {
    expect(
      isClerkFailure({
        code: "failed_to_load_clerk_js",
        message: "Clerk: Failed to load Clerk JS, failed to load script",
      })
    ).toBe(true);
  });

  it("claims the lazy-proxy errors thrown after the load was swallowed", () => {
    expect(isClerkFailure(new Error("Failed to hydrate latest Clerk JS"))).toBe(true);
    expect(
      isClerkFailure(new Error("__internal_toSnapshot called before Clerk is loaded"))
    ).toBe(true);
  });

  it("refuses unrelated failures so they keep propagating", () => {
    expect(isClerkFailure(new TypeError("Cannot read properties of undefined (reading 'map')"))).toBe(
      false
    );
    expect(isClerkFailure(new Error("Failed to fetch /api/scans"))).toBe(false);
  });

  it("refuses empty and non-object throws", () => {
    expect(isClerkFailure(null)).toBe(false);
    expect(isClerkFailure(undefined)).toBe(false);
    expect(isClerkFailure("boom")).toBe(false);
  });
});
