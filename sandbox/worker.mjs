/**
 * Sandbox worker supervisor.
 *
 * One HTTP process, three jobs, all of them about *bounded trust*:
 *
 *   POST /boot      — receive a base64 zip of the uploaded project, extract it
 *                     with the same hardening as the production extractor,
 *                     start it as a child with an empty-ish env, return a
 *                     one-time token + local URL.
 *   POST /attack    — run nuclei against the booted target. Token required.
 *   POST /teardown  — kill the child, wipe the extracted tree. Token required.
 *
 * This process runs inside a disposable VM whose entire purpose is to hold
 * attacker code. It therefore holds no secrets, accepts no public ingress, and
 * treats every byte of the archive as data. The web app calls this supervisor;
 * nothing else ever talks to it.
 */
import { createServer } from "node:http";
import { randomBytes, createHash, timingSafeEqual } from "node:crypto";
import { writeFile, mkdir, rm, readFile, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";

const PORT = Number(process.env.PORT ?? 8080);
const TARGET_PORT = 31000 + Math.floor(Math.random() * 20000);
/** Hard lifetime for one scan: the web app's budget is 60s; this is mercy margin. */
const SCAN_TTL_MS = 5 * 60 * 1000;

const TOKEN = randomBytes(24).toString("hex");
const TOKEN_HASH = createHash("sha256").update(TOKEN).digest();

let busy = false;
let target = null; // { proc, dir }
let expiresAt = 0;

const ok = (res, body) => {
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};
const fail = (res, code, message) => {
  res.writeHead(code, { "content-type": "application/json" });
  res.end(JSON.stringify({ error: message }));
};

/** Constant-time bearer check. The token never touches a log. */
function authorized(req) {
  const header = req.headers.authorization ?? "";
  const given = Buffer.from(header.replace(/^Bearer\s+/i, ""), "utf8").subarray(0, 32);
  const want = TOKEN_HASH.subarray(0, 32);
  return given.length === want.length && timingSafeEqual(given, want);
}

async function extractZip(zipPath, destDir) {
  // Same hardening as the production extractor (apps/web/src/lib/pipeline/extract.ts):
  // zip-slip, bombs, and symlinks are rejected. Reimplemented here as a small
  // yauzl wrapper to keep the image dependency-free.
  const { extractZip: hardened } = await import("./extract-reporadar.mjs");
  return hardened(zipPath, destDir);
}

async function bootArchive(base64) {
  const buf = Buffer.from(base64, "base64");
  if (buf.byteLength < 20 || buf.byteLength > 20 * 1024 * 1024) {
    throw new Error("archive outside the 20-byte…20MB acceptance window");
  }
  const dir = await mkdtemp(join(tmpdir(), "target-"));
  const zipPath = join(dir, "upload.zip");
  await writeFile(zipPath, buf);
  const { files } = await extractZip(zipPath, join(dir, "app"));
  await rm(zipPath, { force: true });
  if (files === 0) throw new Error("no files extracted — not a valid project archive");

  // The child env is generated, never inherited: there is nothing to inherit
  // that the untrusted app should see.
  const proc = spawn("sh", ["-lc", "npm start --silent || node server.js || node index.js || node app.js"], {
    cwd: join(dir, "app"),
    env: {
      PATH: process.env.PATH,
      HOME: "/tmp",
      TMPDIR: "/tmp",
      LANG: "C.UTF-8",
      PORT: String(TARGET_PORT),
      NODE_ENV: "production",
    },
    stdio: "ignore",
    detached: true, // own process group: one kill takes the whole tree down
  });

  const url = `http://127.0.0.1:${TARGET_PORT}`;
  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) throw new Error("target exited during boot");
    const up = await fetch(url, { signal: AbortSignal.timeout(1500) })
      .then((r) => r.status < 500)
      .catch(() => false);
    if (up) return { proc, dir };
    await new Promise((r) => setTimeout(r, 500));
  }
  proc.kill("SIGKILL");
  throw new Error("target never accepted connections within 20s");
}

function teardown() {
  if (target?.proc && target.proc.exitCode === null) {
    try { process.kill(-target.proc.pid, "SIGKILL"); } catch { /* gone */ }
  }
  if (target?.dir) rm(target.dir, { recursive: true, force: true }).catch(() => {});
  target = null;
  busy = false;
  expiresAt = 0;
}

const server = createServer((req, res) => {
  const chunks = [];
  req.on("data", (c) => {
    chunks.push(c);
    if (chunks.length > 800) req.destroy(); // ~20MB base64 ceiling
  });
  req.on("end", async () => {
    const body = Buffer.concat(chunks).toString("utf8");
    const url = new URL(req.url ?? "/", "http://x");

    if (url.pathname === "/health") return ok(res, { ok: true, busy });

    if (url.pathname === "/boot" && req.method === "POST") {
      if (busy) return fail(res, 429, "a scan is already running on this machine");
      busy = true;
      expiresAt = Date.now() + SCAN_TTL_MS;
      try {
        const { archive } = JSON.parse(body);
        target = await bootArchive(archive);
        setTimeout(teardown, SCAN_TTL_MS).unref();
        return ok(res, { token: TOKEN, url: `http://127.0.0.1:${TARGET_PORT}` });
      } catch (err) {
        teardown();
        return fail(res, 422, String(err.message ?? err).slice(0, 200));
      }
    }

    if (url.pathname === "/attack" && req.method === "POST") {
      if (!authorized(req)) return fail(res, 401, "bad token");
      if (!target) return fail(res, 409, "no target booted");
      try {
        const { paths = [], methods = ["GET", "POST"] } = JSON.parse(body);
        // Same safety rails as packages/scanners: no destructive templates.
        const args = [
          "-u", `http://127.0.0.1:${TARGET_PORT}`,
          "-json", "-silent", "-nc",
          "-rl", "40", "-timeout", "5", "-retries", "1",
          "-severity", "medium,high,critical",
          "-exclude-tags", "intrusive,destructive,fuzz",
        ];
        for (const p of paths.slice(0, 50)) args.push("-path", String(p).slice(0, 200));
        const child = spawn("nuclei", args, { stdio: ["ignore", "pipe", "pipe"] });
        let out = "";
        child.stdout.on("data", (d) => (out += d));
        child.on("close", () => {
          const raw = out
            .split("\n")
            .filter((l) => l.trim())
            .map((l) => { try { return JSON.parse(l); } catch { return null; } })
            .filter(Boolean);
          return ok(res, { raw, warnings: [] });
        });
        return;
      } catch (err) {
        return fail(res, 400, String(err.message ?? err).slice(0, 160));
      }
    }

    if (url.pathname === "/teardown" && req.method === "POST") {
      if (!authorized(req)) return fail(res, 401, "bad token");
      teardown();
      return ok(res, { ok: true });
    }

    fail(res, 404, "unknown route");
  });
});

server.listen(PORT, () => console.log(`[sandbox] supervisor listening on :${PORT}`));

// Unhandled failure of the untrusted child must not wedge the machine forever:
// the TTL timeout plus Fly's autostop=stop are the outer safety nets.
process.on("uncaughtException", (err) => {
  console.error("[sandbox] uncaught:", err.message);
  teardown();
});
