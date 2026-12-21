import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bearerToken, hashCiToken, mintCiToken } from "../apps/web/src/lib/ci-token.js";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const tokensFn = read("../convex/functions/tokens.ts");
const tokensRoute = read("../apps/web/src/app/api/ci/tokens/route.ts");
const scanRoute = read("../apps/web/src/app/api/ci/scan/route.ts");
const pollRoute = read("../apps/web/src/app/api/ci/scan/[id]/route.ts");

describe("CI tokens", () => {
  it("mints a prefixed token whose label cannot be used as a secret", () => {
    const minted = mintCiToken();
    expect(minted.token.startsWith("scrut_ci_")).toBe(true);
    expect(minted.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(minted.label).toContain("…");
    expect(minted.label.length).toBeLessThan(minted.token.length);
    expect(hashCiToken(minted.token)).toBe(minted.hash);
  });

  it("mints a different secret every time", () => {
    expect(mintCiToken().token).not.toBe(mintCiToken().token);
  });

  it("accepts only a real Bearer token", () => {
    const req = (header?: string) =>
      new Request("https://example.test", {
        headers: header ? { authorization: header } : {},
      });
    const good = mintCiToken().token;
    expect(bearerToken(req(`Bearer ${good}`))).toBe(good);
    expect(bearerToken(req("Bearer not-a-scrut-token"))).toBeNull();
    expect(bearerToken(req(`Basic ${good}`))).toBeNull();
    expect(bearerToken(req())).toBeNull();
    // Query parameters are not a fallback: a token in a URL leaks through logs.
    expect(
      bearerToken(new Request(`https://example.test/?token=${good}`))
    ).toBeNull();
  });

  it("stores only the digest, never the raw token", () => {
    expect(tokensFn).toContain("tokenHash");
    expect(tokensFn).not.toMatch(/token:\s*v\.string\(\)/);
    // The one place the secret is returned says so in the response.
    expect(tokensRoute).toContain("The one and only time the secret is returned");
  });

  it("spends the plan allowance instead of granting a second one", () => {
    // CI spends the owner's entitlement (Pro monthly or trial daily); a token
    // is not a plan.
    expect(scanRoute).toContain("getScanAccess(ownerId)");
    expect(scanRoute).toContain("windowLimit: access.windowLimit");
    expect(scanRoute).toContain("monthlyLimitBody");
  });

  it("scopes a poll to the token's owner and fails a failed scan", () => {
    expect(pollRoute).toContain("scan.ownerId !== token.ownerId");
    expect(pollRoute).toContain('scan.status === "failed"');
    expect(pollRoute).not.toContain("token.ownerId !== token.ownerId");
  });
});
