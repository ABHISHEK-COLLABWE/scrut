import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const dockerfile = read("../Dockerfile.worker");
const dockerignore = read("../.dockerignore");
const compose = read("../docker-compose.worker.yml");
const ci = read("../.github/workflows/ci.yml");
const envTemplate = read("../.env.worker.example");
const check = read("../scripts/check-worker-health.mjs");
const gitignore = read("../.gitignore");

describe("worker container", () => {
  it("builds production dependencies and runs the worker as non-root", () => {
    expect(dockerfile).toContain("FROM node:24-bookworm-slim");
    expect(dockerfile).toContain("npm ci --omit=dev");
    expect(dockerfile).toContain("USER node");
    expect(dockerfile).toContain("node_modules/jiti/lib/jiti-cli.mjs");
    expect(dockerfile).toContain("STOPSIGNAL SIGTERM");
    expect(dockerfile).toContain("HEALTHCHECK");
    expect(dockerfile).toContain("convex/_generated");
    expect(dockerfile).not.toMatch(/COPY\s+\.\s+\./);
  });

  it("does not bake environment files or tests into the image", () => {
    expect(dockerignore).toContain(".env.*");
    expect(dockerignore).toContain("tests");
    expect(dockerignore).toContain("**/.next");
    expect(dockerignore).toContain("!scripts/scan-worker.ts");
  });

  it("runs read-only with dropped capabilities and a bounded shutdown", () => {
    expect(compose).toContain("read_only: true");
    expect(compose).toContain("no-new-privileges:true");
    expect(compose).toContain("cap_drop:");
    expect(compose).toContain("- ALL");
    expect(compose).toContain("stop_grace_period: 45s");
    expect(compose).toContain("restart: unless-stopped");
    expect(compose).toContain("worker-scratch:/var/lib/scrut");
  });

  it("keeps the template while ignoring the real worker env file", () => {
    expect(envTemplate).toContain("CONVEX_ADMIN_KEY=");
    expect(envTemplate).toContain("SCAN_WORKER_HEALTH_PORT=8787");
    expect(gitignore).toContain("!.env.worker.example");
    expect(gitignore).toContain(".env*");
  });
});

describe("worker CI and alerting", () => {
  it("builds on every change and publishes only from main", () => {
    expect(ci).toContain("Dockerfile.worker");
    expect(ci).toContain("packages: write");
    expect(ci).toContain("docker/build-push-action@v6");
    expect(ci).toContain("github.ref == 'refs/heads/main'");
    expect(ci).toContain("WORKER_DEPLOY_HOOK");
  });

  it("checks queue age and worker poll freshness, not only HTTP 200", () => {
    expect(check).toContain("/api/health");
    expect(check).toContain("/health");
    expect(check).toContain("oldestQueuedAgeSec");
    expect(check).toContain("lastPollAgeSeconds");
    expect(check).toContain("SCAN_QUEUE_ALERT_SEC");
    expect(check).toContain("process.exit(1)");
  });
});
