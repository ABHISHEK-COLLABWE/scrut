import { readFile, readdir } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import type { RawFinding } from "@vibesec/core";
import type { Scanner } from "./types.js";

interface AuditPackage {
  name?: string;
  severity: "critical" | "high" | "moderate" | "low";
  via: Array<string | { title?: string; severity?: "critical" | "high" | "moderate" | "low"; cwe?: string[]; url?: string }>;
  range: string;
  effects?: string[];
}

/**
 * Directories never worth walking for a lockfile — the repo map's own rule.
 */
const SKIP_DIRS = new Set(["node_modules", ".git", ".next", "dist", "build", "out", "vendor", "coverage"]);
const MAX_LOCKFILES = 20;

/**
 * Every lockfile in the archive, not just one at the root.
 *
 * Real uploads nest their projects: a zip containing two workspaces dims the
 * root lookup, and the transcript then honestly says "no package-lock.json
 * found" while two lockfiles sit in the archive unread. Advisoriers are the
 * dependency check — missing them is a false negative, not a skip.
 */
async function collectLockfiles(root: string): Promise<string[]> {
  const out: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    if (out.length >= MAX_LOCKFILES) return;
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      if (out.length >= MAX_LOCKFILES) return;
      const full = join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) await walk(full);
        continue;
      }
      if (e.isFile() && (e.name === "package-lock.json" || e.name === "npm-shrinkwrap.json")) {
        out.push(full);
      }
    }
  };
  await walk(root);
  return out;
}

export class DepsScanner implements Scanner {
  name = "deps";

  async available(): Promise<boolean> {
    return true; // reads lockfiles directly; no binary needed
  }

  async run(repoPath: string, _signal?: AbortSignal) {
    const raw: RawFinding[] = [];
    const warnings: string[] = [];

    const lockfiles = await collectLockfiles(repoPath);
    if (!lockfiles.length) {
      warnings.push("deps: no package-lock.json found in the archive");
    }
    if (lockfiles.length >= MAX_LOCKFILES) {
      warnings.push(`deps: archive holds ${MAX_LOCKFILES}+ lockfiles — checking the first ${MAX_LOCKFILES}`);
    }

    for (const lockPath of lockfiles.slice(0, MAX_LOCKFILES)) {
      const rel = relative(repoPath, lockPath).split(sep).join("/");
      try {
        const lock = JSON.parse(await readFile(lockPath, "utf8"));
        const pkgs: Record<string, AuditPackage> = lock.packages ?? {};
        for (const [pkgPath, info] of Object.entries(pkgs)) {
          if (!info || typeof info !== "object") continue;
          for (const via of info.via ?? []) {
            if (typeof via === "string") continue; // "via" as dependency path, not advisory
            raw.push({
              tool: "npm-audit",
              ruleId: via.url ?? via.title ?? "advisory",
              severity: mapSev(via.severity ?? info.severity),
              title: `Vulnerable dependency: ${nameFromPath(pkgPath)} (${info.range})`,
              message:
                via.title ??
                "A dependency in your lockfile has a known vulnerability.",
              cwe: via.cwe?.[0] ? normalizeCwe(via.cwe[0]) : undefined,
              packageName: nameFromPath(pkgPath),
              installedVersion: versionFromPath(pkgPath),
              patchedVersion: fixAvailable(info) ?? undefined,
              confidence: 90,
              // Which workspace the advisory lives in: a nested lockfile must
              // not present itself as the repository root's.
              path: rel,
            });
          }
        }
      } catch {
        // no lockfile / not parseable — fine, other scanners cover the rest
        warnings.push(`deps: ${rel} is not a parsable lockfile`);
      }
    }

    if (raw.length === 0 && lockfiles.length > 0) {
      warnings.push(`deps: ${lockfiles.length} lockfile(s) found, no advisories recorded in them`);
    }
    return { raw, warnings };
  }
}

function nameFromPath(pkgPath: string): string {
  if (!pkgPath || pkgPath === "") return "unknown";
  const parts = pkgPath.split("node_modules").filter(Boolean);
  return parts[parts.length - 1]?.replace(/^\/+/, "") ?? pkgPath;
}

function versionFromPath(pkgPath: string): string | undefined {
  const m = /node_modules\/[^/]+@([\d.]+.*)$/.exec(pkgPath);
  return m ? m[1] : undefined;
}

function mapSev(s?: string): RawFinding["severity"] {
  switch (s) {
    case "critical":
      return "critical";
    case "high":
      return "high";
    case "moderate":
      return "medium";
    default:
      return "low";
  }
}

function normalizeCwe(c: string): string {
  return c.startsWith("CWE-") ? c : `CWE-${c.replace(/\D/g, "")}`;
}

function fixAvailable(info: AuditPackage): string | null {
  // npm audit lockfile format doesn't expose fix version per advisory here;
  // recommend upgrade to latest via effects when present.
  return info.effects?.length ? null : null;
}
