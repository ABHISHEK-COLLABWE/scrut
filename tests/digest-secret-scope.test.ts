import { describe, expect, it } from "vitest";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildDigest, selectFilesForReview } from "../packages/analyst/src/pipeline.js";
import { isSecretBearingPath } from "../packages/analyst/src/digest-scope.js";
import { runTool } from "../packages/analyst/src/buddy-agent.js";
import { regexSecretScan } from "../packages/scanners/src/regex-secret.js";
import type { RepoMap } from "../packages/core/src/schemas.js";

/**
 * What may leave the machine inside a model prompt.
 *
 * The scan exists to tell a developer "your .env is committed". It used to
 * deliver that advice by pasting the .env into a request to a third-party
 * gateway — the same request the finding warns about. These tests pin the
 * boundary: credential files are withheld from every prompt path, and the
 * local secret scanner still reports them so withholding costs no detection.
 */

const SECRET_VALUE = "sk_live_abcdefghijklmnopqrstuvwxyz012345";

async function fixture(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "digest-scope-"));
  await mkdir(join(dir, "src", "config"), { recursive: true });
  await mkdir(join(dir, "deploy"), { recursive: true });
  await writeFile(join(dir, ".env"), `STRIPE_SECRET_KEY=${SECRET_VALUE}\nPORT=3000\n`);
  await writeFile(join(dir, ".env.local"), `SENDGRID_API_KEY=SG.abcdefghijklmnop\n`);
  await writeFile(join(dir, ".env.example"), `STRIPE_SECRET_KEY=\nPORT=3000\n`);
  await writeFile(join(dir, "deploy", "server.pem"), `-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEA\n-----END RSA PRIVATE KEY-----\n`);
  await writeFile(join(dir, "src", "config", "db.ts"), `export const pool = createPool(process.env.DATABASE_URL);\n`);
  return dir;
}

function repoMapFor(paths: string[]): RepoMap {
  return {
    files: paths.map((path) => ({
      path,
      bytes: 100,
      ext: path.slice(path.lastIndexOf(".")),
      isConfig: /\.(json|ya?ml|toml|env)$/.test(path) || path.startsWith(".env"),
    })),
    languages: ["typescript"],
    frameworks: ["Node.js"],
    fileCount: paths.length,
  };
}

describe("isSecretBearingPath", () => {
  it("matches files whose contents are the credential", () => {
    for (const path of [
      ".env",
      ".env.local",
      ".env.production",
      "config/prod.env",
      ".envrc",
      "deploy/server.pem",
      "certs/tls.key",
      "keys/service.p12",
      "id_rsa",
      ".aws/credentials",
      "secrets.yml",
      "terraform.tfstate",
    ]) {
      expect(isSecretBearingPath(path), path).toBe(true);
    }
  });

  it("leaves code, templates and public halves readable", () => {
    for (const path of [
      ".env.example",
      "config/prod.env.sample",
      "src/config/env.ts",
      "src/lib/environment.ts",
      "docker-compose.yml",
      "package.json",
      "id_rsa.pub",
      "README.md",
    ]) {
      expect(isSecretBearingPath(path), path).toBe(false);
    }
  });
});

describe("selectFilesForReview", () => {
  it("never ranks a credential file into the digest", () => {
    const picked = selectFilesForReview(
      repoMapFor([".env", ".env.local", "deploy/server.pem", "src/config/db.ts"])
    );
    expect(picked).toEqual(["src/config/db.ts"]);
  });

  it("still ranks ordinary config and code", () => {
    const picked = selectFilesForReview(
      repoMapFor(["package.json", "src/routes/auth.ts", "src/config/db.ts"])
    );
    expect(picked).toContain("src/routes/auth.ts");
    expect(picked).toContain("package.json");
  });
});

describe("buildDigest", () => {
  it("withholds a credential file even when handed its path directly", async () => {
    const dir = await fixture();
    try {
      const digest = await buildDigest(dir, [".env", "src/config/db.ts"]);
      expect(digest).not.toContain(SECRET_VALUE);
      expect(digest).not.toContain("STRIPE_SECRET_KEY");
      expect(digest).toContain("src/config/db.ts");
      expect(digest).toContain("createPool");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("leaves no credential value in a digest built from the full selection", async () => {
    const dir = await fixture();
    try {
      const map = repoMapFor([".env", ".env.local", "deploy/server.pem", "src/config/db.ts"]);
      const digest = await buildDigest(dir, selectFilesForReview(map));
      expect(digest).not.toContain(SECRET_VALUE);
      expect(digest).not.toContain("SG.abcdefghijklmnop");
      expect(digest).not.toContain("BEGIN RSA PRIVATE KEY");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("buddy agent tools (the default ANALYST_MODE)", () => {
  it("refuses read_file on a credential file", async () => {
    const dir = await fixture();
    try {
      const map = repoMapFor([".env", "src/config/db.ts"]);
      const { log } = await runTool("read_file", { path: ".env" }, {
        repoPath: dir,
        repoMap: map,
        targetUrl: null,
        filesSeen: new Set(map.files.map((f) => f.path)),
      });
      const text = log.join("\n");
      expect(text).toContain("withheld");
      expect(text).not.toContain(SECRET_VALUE);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("never returns a credential line from grep", async () => {
    const dir = await fixture();
    try {
      const map = repoMapFor([".env", ".env.local", "src/config/db.ts"]);
      const ctx = {
        repoPath: dir,
        repoMap: map,
        targetUrl: null,
        filesSeen: new Set(map.files.map((f) => f.path)),
      };

      const secret = await runTool("grep", { pattern: "STRIPE" }, ctx);
      const secretText = secret.log.join("\n");
      expect(secretText).not.toContain(SECRET_VALUE);
      expect(secretText).not.toContain("SG.abcdefghijklmnop");

      // Control: the same tool still finds an ordinary line, so the absence
      // above is the guard and not a grep that quietly matches nothing.
      const control = await runTool("grep", { pattern: "createPool" }, ctx);
      expect(control.log.join("\n")).toContain("src/config/db.ts");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("regexSecretScan coverage behind the exclusion", () => {
  it("reports .env.local, which the extension list alone would skip", async () => {
    const dir = await fixture();
    try {
      const findings = await regexSecretScan(dir);
      const envLocal = findings.filter((f) => f.path === ".env.local");
      expect(envLocal.length).toBeGreaterThan(0);
      expect(envLocal[0]!.ruleId).toBe("env-file-committed");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("reports private key material in a .pem", async () => {
    const dir = await fixture();
    try {
      const findings = await regexSecretScan(dir);
      const pem = findings.filter((f) => f.path === "deploy/server.pem");
      expect(pem.map((f) => f.ruleId)).toContain("private-key");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("does not flag a template", async () => {
    const dir = await fixture();
    try {
      const findings = await regexSecretScan(dir);
      expect(findings.filter((f) => f.path === ".env.example")).toEqual([]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
