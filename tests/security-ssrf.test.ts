import { describe, expect, it, vi } from "vitest";
import {
  assertPublicHost,
  assertPublicTarget,
  probePublicTarget,
  validateTargetUrl,
} from "../apps/web/src/lib/url-target";
import { UserSafeError } from "../apps/web/src/lib/failure";

/**
 * Adversarial URL-guard suite: the payloads an attacker would send to turn the
 * scanner into a request-forgery proxy against our own infrastructure — cloud
 * metadata, localhost admin ports, private RFC1918 ranges. Every case here is
 * a known SSRF bypass trick; none may pass.
 */

const PRIVATE = /public/i;

function rejects(raw: string) {
  expect(() => validateTargetUrl(raw), raw).toThrow(UserSafeError);
  expect(() => validateTargetUrl(raw), raw).toThrow(PRIVATE);
}

describe("validateTargetUrl vs host obfuscation", () => {
  it("blocks loopback in every numeric spelling", () => {
    for (const raw of [
      "http://127.0.0.1/",
      "http://127.1/",
      "http://2130706433/", // decimal integer IP
      "http://0x7f000001/", // hex integer IP
      "http://0x7f.1/", // hex octets
      "http://0177.0.0.1/", // octal octets
      "http://0.0.0.0/", // unspecified
    ]) {
      rejects(raw);
    }
  });

  it("blocks loopback and metadata through IPv6 literals", () => {
    for (const raw of [
      "http://[::1]/",
      "http://[::]/",
      "http://[::ffff:127.0.0.1]/", // IPv4-mapped loopback
      "http://[::ffff:169.254.169.254]/",
      "http://[fc00::1]/", // unique-local
      "http://[fe80::1]/", // link-local
    ]) {
      rejects(raw);
    }
  });

  it("blocks private v4 ranges and the cloud metadata address", () => {
    for (const raw of [
      "http://10.0.0.9/",
      "http://172.16.0.1/",
      "http://192.168.1.4/",
      "http://169.254.169.254/latest/meta-data/",
      "http://100.64.0.1/", // carrier-grade NAT
    ]) {
      rejects(raw);
    }
  });

  it("blocks local names, including the trailing-dot escape", () => {
    for (const raw of [
      "http://localhost/",
      "http://localhost./", // the dot survives URL parsing
      "http://LOCALHOST/",
      "http://db.internal/",
      "http://printer.local/",
      "http://metadata.google.internal/",
    ]) {
      rejects(raw);
    }
  });

  it("refuses URLs that carry login credentials", () => {
    // Credentials in the address are persisted verbatim as the scan's display
    // name and reach the transcript. A scan never needs them; reject the URL
    // rather than silently storing a secret.
    expect(() => validateTargetUrl("https://user:pass@example.com/app")).toThrow(
      /credentials|username|password/i
    );
    expect(() => validateTargetUrl("https://user@example.com/app")).toThrow(
      /credentials|username|password/i
    );
  });

  it("still accepts honest public targets", () => {
    expect(validateTargetUrl("https://example.com/app").hostname).toBe("example.com");
    expect(validateTargetUrl("http://my-app.vercel.app").protocol).toBe("http:");
  });
});

describe("DNS answers: a public name is not a public host", () => {
  it("refuses a public-looking name that resolves to loopback", async () => {
    await expect(
      assertPublicHost("evil.example", async () => [{ address: "127.0.0.1" }])
    ).rejects.toThrow(PRIVATE);
  });

  it("refuses decimal/hex answers the resolver hands back verbatim", async () => {
    await expect(
      assertPublicHost("evil.example", async () => [{ address: "2130706433" }])
    ).rejects.toThrow(PRIVATE);
    await expect(
      assertPublicHost("evil.example", async () => [{ address: "0x7f000001" }])
    ).rejects.toThrow(PRIVATE);
  });

  it("refuses private IPv6 answers, including mapped IPv4", async () => {
    for (const address of ["::1", "fc00::1", "fe80::1", "::ffff:127.0.0.1"]) {
      await expect(
        assertPublicHost("evil.example", async () => [{ address }]),
        address
      ).rejects.toThrow(PRIVATE);
    }
  });

  it("refuses when just one of several answers is private", async () => {
    await expect(
      assertPublicHost("roundrobin.example", async () => [
        { address: "93.184.216.34" },
        { address: "10.0.0.5" },
      ])
    ).rejects.toThrow(PRIVATE);
  });
});

describe("redirect pivots", () => {
  it("never fetches a redirect target at a private address", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: RequestInfo | URL) => {
        calls.push(String(url));
        return new Response(null, {
          status: 302,
          headers: { location: "http://169.254.169.254/latest/meta-data/" },
        });
      })
    );

    const ok = await probePublicTarget(
      new URL("https://public.example/start"),
      1000,
      async () => [{ address: "93.184.216.34" }]
    );

    expect(ok).toBe(false);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toContain("public.example");
    vi.unstubAllGlobals();
  });

  it("refuses a target whose DNS answer is private before any request", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const ok = await probePublicTarget(
      new URL("https://internal.example/"),
      1000,
      async () => [{ address: "10.0.0.5" }]
    );

    expect(ok).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("caps the redirect chain", async () => {
    let hops = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        hops++;
        return new Response(null, {
          status: 302,
          headers: { location: `https://public.example/hop-${hops}` },
        });
      })
    );

    const ok = await probePublicTarget(
      new URL("https://public.example/loop"),
      1000,
      async () => [{ address: "93.184.216.34" }]
    );

    expect(ok).toBe(false);
    expect(hops).toBeLessThanOrEqual(4); // original + 3 redirects
    vi.unstubAllGlobals();
  });
});

describe("assertPublicTarget composes both halves", () => {
  it("rejects a lexical host before DNS is consulted", async () => {
    let asked = false;
    await expect(
      assertPublicTarget(new URL("http://127.0.0.1/"), async () => {
        asked = true;
        return [{ address: "93.184.216.34" }];
      })
    ).rejects.toThrow(PRIVATE);
    expect(asked).toBe(false);
  });
});
