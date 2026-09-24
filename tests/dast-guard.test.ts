import { describe, expect, it, afterEach } from "vitest";
import { assertLiveDastIsolation, bootLiveTarget } from "../packages/scanners/src/live-target.js";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const ENV_KEYS = [
  "ENABLE_LIVE_DAST",
  "NODE_ENV",
  "DAST_SANDBOX_URL",
  "DAST_ALLOW_INSECURE",
] as const;

function withEnv(values: Partial<Record<(typeof ENV_KEYS)[number], string>>, fn: () => Promise<void>) {
  const saved = new Map(ENV_KEYS.map((k) => [k, process.env[k]]));
  for (const k of ENV_KEYS) delete process.env[k];
  Object.assign(process.env, values);
  return fn().finally(() => {
    for (const k of ENV_KEYS) {
      const v = saved.get(k);
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });
}

describe("live DAST isolation guard", () => {
  afterEach(() => {
    for (const k of ENV_KEYS) delete process.env[k];
  });

  it("refuses attacker code in production with no sandbox configured", () => {
    withEnv({ ENABLE_LIVE_DAST: "1", NODE_ENV: "production" }, async () => {
      expect(() => assertLiveDastIsolation()).toThrow(/DAST_SANDBOX_URL/);
    });
  });

  it("names the explicit override in the refusal", () => {
    withEnv({ ENABLE_LIVE_DAST: "1", NODE_ENV: "production" }, async () => {
      expect(() => assertLiveDastIsolation()).toThrow(/DAST_ALLOW_INSECURE/);
    });
  });

  it("passes when a sandbox URL is configured", () => {
    withEnv(
      { ENABLE_LIVE_DAST: "1", NODE_ENV: "production", DAST_SANDBOX_URL: "https://sandbox.example" },
      async () => {
        expect(() => assertLiveDastIsolation()).not.toThrow();
      }
    );
  });

  it("passes when the insecure override is set explicitly", () => {
    withEnv({ ENABLE_LIVE_DAST: "1", NODE_ENV: "production", DAST_ALLOW_INSECURE: "1" }, async () => {
      expect(() => assertLiveDastIsolation()).not.toThrow();
    });
  });

  it("stays silent in development", () => {
    withEnv({ ENABLE_LIVE_DAST: "1", NODE_ENV: "development" }, async () => {
      expect(() => assertLiveDastIsolation()).not.toThrow();
    });
  });

  it("never boots anything when disabled, whatever the environment", async () => {
    const dir = await mkdtemp(join(tmpdir(), "dast-guard-"));
    await writeFile(
      join(dir, "package.json"),
      JSON.stringify({ name: "x", dependencies: { express: "4" } })
    );
    await withEnv({ NODE_ENV: "development" }, async () => {
      expect(await bootLiveTarget(dir)).toBeNull();
    });
    await rm(dir, { recursive: true, force: true });
  });
});
