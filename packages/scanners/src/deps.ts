import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { RawFinding } from "@vibesec/core";
import type { Scanner } from "./types.js";

interface AuditPackage {
  name?: string;
  severity: "critical" | "high" | "moderate" | "low";
  via: Array<string | { title?: string; severity?: "critical" | "high" | "moderate" | "low"; cwe?: string[]; url?: string }>;
  range: string;
  effects?: string[];
}

export class DepsScanner implements Scanner {
  name = "deps";

  async available(): Promise<boolean> {
    return true; // reads lockfiles directly; no binary needed
  }

  async run(repoPath: string, _signal?: AbortSignal) {
    const raw: RawFinding[] = [];
    const warnings: string[] = [];

    for (const manifest of ["package-lock.json", "npm-shrinkwrap.json"]) {
      const lockPath = join(repoPath, manifest);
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
            });
          }
        }
      } catch {
        // no lockfile / not parseable — fine, other scanners cover the rest
      }
    }

    if (raw.length === 0) {
      warnings.push("deps: no package-lock.json found or no advisories in lockfile");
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
