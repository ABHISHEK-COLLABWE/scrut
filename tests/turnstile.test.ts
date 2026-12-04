import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Turnstile is the only Cloudflare runtime control that can be installed on a
 * Vercel hostname (WAF needs a custom domain/zone). These tests pin the
 * server-side contract: disabled is a no-op, enabled is fail-closed, and a
 * token is accepted only when success, action and hostname all match.
 */
import {
  turnstileEnabled,
  turnstileHostnames,
  turnstileStatus,
  verifyTurnstile,
} from "../apps/web/src/lib/turnstile";

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

function request() {
  return new Request("https://securoapp.vercel.app/api/waitlist", {
    method: "POST",
    headers: { "cf-connecting-ip": "203.0.113.7" },
  });
}

function siteverify(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "site-key");
  vi.stubEnv("TURNSTILE_SECRET_KEY", "server-secret");
  vi.stubEnv("TURNSTILE_HOSTNAMES", "securoapp.vercel.app");
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Turnstile configuration", () => {
  it("is disabled unless both keys are present", () => {
    expect(turnstileEnabled()).toBe(true);
    expect(turnstileStatus()).toEqual({
      enabled: true,
      action: "waitlist",
      hostnames: 1,
    });

    vi.stubEnv("TURNSTILE_SECRET_KEY", "");
    expect(turnstileEnabled()).toBe(false);

    vi.stubEnv("TURNSTILE_SECRET_KEY", "server-secret");
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "");
    expect(turnstileEnabled()).toBe(false);
  });

  it("normalizes the hostname allowlist", () => {
    vi.stubEnv("TURNSTILE_HOSTNAMES", " SecuroApp.Vercel.App , localhost , ");
    expect(turnstileHostnames()).toEqual(new Set(["securoapp.vercel.app", "localhost"]));
  });

  it("allows the write when disabled, without calling Siteverify", async () => {
    vi.stubEnv("TURNSTILE_SECRET_KEY", "");

    const verdict = await verifyTurnstile(request(), undefined, "waitlist");

    expect(verdict).toEqual({ ok: true, skipped: true });
    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("verifyTurnstile", () => {
  it("rejects a missing token when enabled", async () => {
    const verdict = await verifyTurnstile(request(), undefined, "waitlist");

    expect(verdict).toMatchObject({ ok: false, status: 403 });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("fails closed when the hostname allowlist is empty", async () => {
    vi.stubEnv("TURNSTILE_HOSTNAMES", "");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});

    const verdict = await verifyTurnstile(request(), "token", "waitlist");

    expect(verdict).toMatchObject({ ok: false, status: 503 });
    expect(fetch).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledOnce();
  });

  it("accepts a token only after success, action and hostname all match", async () => {
    const fetchMock = vi.fn(async () =>
      siteverify({ success: true, action: "waitlist", hostname: "securoapp.vercel.app" })
    );
    vi.stubGlobal("fetch", fetchMock);

    const verdict = await verifyTurnstile(request(), "token", "waitlist");

    expect(verdict).toEqual({ ok: true, skipped: false });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(SITEVERIFY);
    const body = init.body as URLSearchParams;
    expect(body.get("secret")).toBe("server-secret");
    expect(body.get("response")).toBe("token");
    expect(body.get("remoteip")).toBe("203.0.113.7");
  });

  it("rejects a token minted for another action", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        siteverify({ success: true, action: "scan", hostname: "securoapp.vercel.app" })
      )
    );
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    const verdict = await verifyTurnstile(request(), "token", "waitlist");

    expect(verdict).toMatchObject({ ok: false, status: 403 });
    expect(warn).toHaveBeenCalledOnce();
  });

  it("rejects a token minted for another hostname", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        siteverify({ success: true, action: "waitlist", hostname: "evil.example" })
      )
    );
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const verdict = await verifyTurnstile(request(), "token", "waitlist");

    expect(verdict).toMatchObject({ ok: false, status: 403 });
  });

  it("rejects an unsuccessful verdict", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        siteverify({ success: false, "error-codes": ["invalid-input-response"] })
      )
    );
    vi.spyOn(console, "warn").mockImplementation(() => {});

    const verdict = await verifyTurnstile(request(), "token", "waitlist");

    expect(verdict).toMatchObject({ ok: false, status: 403 });
  });

  it("fails closed when Siteverify is unreachable", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new Error("network down"))));

    const verdict = await verifyTurnstile(request(), "token", "waitlist");

    expect(verdict).toMatchObject({ ok: false, status: 503 });
  });

  it("fails closed on a non-2xx Siteverify response", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => siteverify({}, 500)));

    const verdict = await verifyTurnstile(request(), "token", "waitlist");

    expect(verdict).toMatchObject({ ok: false, status: 503 });
  });

  it("does not send remoteip when the request has no client address", async () => {
    const fetchMock = vi.fn(async () =>
      siteverify({ success: true, action: "waitlist", hostname: "securoapp.vercel.app" })
    );
    vi.stubGlobal("fetch", fetchMock);

    const req = new Request("https://securoapp.vercel.app/api/waitlist", { method: "POST" });
    const verdict = await verifyTurnstile(req, "token", "waitlist");

    expect(verdict).toEqual({ ok: true, skipped: false });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect((init.body as URLSearchParams).has("remoteip")).toBe(false);
  });
});
