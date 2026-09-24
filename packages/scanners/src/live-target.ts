import { spawn, type ChildProcess } from "node:child_process";
import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { which } from "./fallbacks.js";

// ---------------------------------------------------------------------------
// Live target: boot the uploaded app as a child process so Nuclei and the
// agentic pentest can probe a *running* instance.
//
// ⚠️  THREAT MODEL — read before enabling ENABLE_LIVE_DAST.
// Running the uploaded app means running *attacker-supplied code*. That is the
// whole point of dynamic testing, and it is also arbitrary remote code
// execution by design. Two rules make it survivable:
//
//   1. The child gets a MINIMAL env (see sandboxEnv). If you pass process.env
//      through, an uploaded `server.js` can read DATABASE_URL, REDIS_URL,
//      OPENROUTER_API_KEY and SMTP_PASS and exfiltrate all of them. It could
//      also connect straight to Postgres and read or delete every customer row.
//   2. The child must run where those things do not live. Today the worker runs
//      the target in-process on the same host as the real secrets; the child
//      can still open sockets to localhost services. Real isolation needs a
//      disposable container/gVisor microVM per scan with no secrets mounted and
//      no egress to the internal network. Until that exists, treat a live scan
//      as "the attacker is already inside this box".
// ---------------------------------------------------------------------------

/**
 * Environment for the untrusted child process: an explicit allowlist, never a
 * spread of process.env. Anything not listed here is invisible to the app we
 * are testing.
 */
// Typed as ProcessEnv rather than Record<string, string>: `spawn`'s options
// expect ProcessEnv, and a bare record is not assignable to it because Next's
// global types require an explicit NODE_ENV key. That mismatch only appears when
// this file is typechecked through the web app's tsconfig, which is exactly what
// happens once the pipeline imports this package.
function sandboxEnv(port: number): NodeJS.ProcessEnv {
  return {
    PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin",
    HOME: process.env.TMPDIR ?? "/tmp",
    TMPDIR: process.env.TMPDIR ?? "/tmp",
    LANG: process.env.LANG ?? "C.UTF-8",
    PORT: String(port),
    NODE_ENV: "production",
    // Deliberately absent: DATABASE_URL, REDIS_URL, OPENROUTER_API_KEY,
    // SMTP_*, APP_URL, and every other secret this process holds.
  };
}

export interface LiveTarget {
  url: string;
  proc: ChildProcess | null;
  kind: string;
}

/**
 * The isolation guard, exported so tests (and future callers) can check the
 * policy without booting anything. Throws when live DAST is about to run
 * attacker-supplied code inside the production runtime with no isolation.
 *
 * On serverless there is no container-per-scan boundary — the child shares the
 * runtime's network namespace and every secret the function holds, whatever
 * sandboxEnv() strips from its own env. A dedicated sandbox worker
 * (sandbox/README.md) provides the isolation; without one, production must
 * either point at it or accept the risk explicitly.
 */
export function assertLiveDastIsolation(): void {
  if (
    process.env.NODE_ENV === "production" &&
    process.env.DAST_ALLOW_INSECURE !== "1" &&
    !process.env.DAST_SANDBOX_URL?.trim()
  ) {
    throw new Error(
      "ENABLE_LIVE_DAST is set but no DAST_SANDBOX_URL is configured: refusing to run " +
        "attacker-supplied code inside the production runtime without container isolation. " +
        "Deploy the disposable sandbox worker (sandbox/README.md) and point DAST_SANDBOX_URL at it, " +
        "or set DAST_ALLOW_INSECURE=1 to accept the risk explicitly."
    );
  }
}

export async function bootLiveTarget(repoPath: string): Promise<LiveTarget | null> {
  if (process.env.ENABLE_LIVE_DAST !== "1") return null; // opt-in via env

  assertLiveDastIsolation();

  const kind = await detectAppType(repoPath);
  if (!kind) return null;

  const port = 31000 + Math.floor(Math.random() * 20000);
  const url = `http://127.0.0.1:${port}`;

  const cmds: Record<string, { cmd: string; args: string[]; cwd?: string }> = {
    "node-express": { cmd: await which("node") ? "node" : "", args: ["server.js"] },
    "node-npm": { cmd: "npm", args: ["start"] },
    python: { cmd: "python3", args: ["-m", "http.server", String(port), "--bind", "127.0.0.1"] },
  };
  const chosen =
    kind === "node-express" && (await which("node"))
      ? cmds["node-express"]
      : kind === "python"
        ? cmds.python!
        : kind === "node-npm" && (await which("npm"))
          ? cmds["node-npm"]
          : null;
  if (!chosen || !chosen.cmd) return null;

  const proc = spawn(chosen.cmd, chosen.args, {
    cwd: repoPath,
    env: sandboxEnv(port),
    stdio: "ignore",
    detached: false,
  });

  // Wait briefly for the server to accept connections
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const up = await probe(url).catch(() => false);
    if (up) return { url, proc, kind };
    await sleep(500);
  }
  proc.kill("SIGKILL");
  return null;
}

export function killLiveTarget(t: LiveTarget | null): void {
  if (t?.proc && t.proc.exitCode === null) {
    try { t.proc.kill("SIGKILL"); } catch { /* already gone */ }
  }
}

async function detectAppType(repoPath: string): Promise<string | null> {
  try {
    await access(join(repoPath, "package.json"));
    const pkg = JSON.parse(await readFile(join(repoPath, "package.json"), "utf8")) as {
      scripts?: Record<string, string>;
      dependencies?: Record<string, string>;
    };
    if (pkg.dependencies?.express || pkg.dependencies?.fastify || pkg.dependencies?.["koa"]) {
      if (pkg.dependencies?.next) return "node-next";
      // Prefer server.js / app.js / index.js at root
      for (const f of ["server.js", "app.js", "index.js"]) {
        try { await access(join(repoPath, f)); return "node-express"; } catch { /* keep looking */ }
      }
      return "node-npm";
    }
    return "node-npm";
  } catch {
    // Python?
    try {
      await access(join(repoPath, "requirements.txt"));
      return "python";
    } catch {
      return null;
    }
  }
}

export function probe(url: string): Promise<boolean> {
  return new Promise((resolve) => {
    fetch(url, { signal: AbortSignal.timeout(2000) })
      .then((r) => resolve(r.status < 500))
      .catch(() => resolve(false));
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
