import { readFile, readdir, stat } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import type { RepoMap } from "@vibesec/core";

const SKIP_DIRS = new Set([
  "node_modules", ".git", "dist", "build", ".next", "out", "coverage",
  "vendor", "__pycache__", ".venv", "venv", "target", ".cache",
]);

const LANG_BY_EXT: Record<string, string> = {
  ".ts": "typescript", ".tsx": "typescript", ".js": "javascript", ".jsx": "javascript",
  ".mjs": "javascript", ".cjs": "javascript", ".py": "python", ".rb": "ruby",
  ".go": "go", ".php": "php", ".java": "java", ".kt": "kotlin", ".rs": "rust",
  ".cs": "csharp", ".sql": "sql", ".sh": "shell", ".vue": "vue", ".svelte": "svelte",
};

const FRAMEWORK_HINTS: Array<[RegExp, string]> = [
  [/next\.config\./, "Next.js"],
  [/nuxt\.config\./, "Nuxt"],
  [/package\.json/, "Node.js"],
  [/requirements\.txt|pyproject\.toml/, "Python"],
  [/Cargo\.toml/, "Rust"],
  [/go\.mod/, "Go"],
  [/composer\.json/, "PHP/Composer"],
  [/Gemfile/, "Ruby"],
  [/tailwind\.config\./, "Tailwind"],
  [/prisma\/schema\.prisma/, "Prisma"],
];

export async function buildRepoMap(repoPath: string): Promise<RepoMap> {
  const files: RepoMap["files"] = [];
  const topNames = new Set<string>();

  async function walk(dir: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
    for (const e of entries) {
      if (SKIP_DIRS.has(e.name)) continue;
      const full = join(dir, e.name);
      if (e.isDirectory()) {
        await walk(full);
      } else if (e.isFile()) {
        const rel = relative(repoPath, full).split(sep).join("/");
        if (repoPath === "") topNames.add(e.name);
        const st = await stat(full).catch(() => null);
        if (!st) continue;
        const ext = (e.name.match(/\.[^.]+$/)?.[0] ?? "").toLowerCase();
        files.push({
          path: rel,
          bytes: st.size,
          ext,
          isConfig: /\.(json|ya?ml|toml|ini|cfg|env|conf|rc)$/.test(e.name) || e.name.startsWith(".env"),
        });
      }
    }
  }

  await walk(repoPath);
  const base = repoPath.split(sep).filter(Boolean).pop() ?? "";
  void base;

  // framework hints from top-level files
  let topEntries: string[] = [];
  try {
    topEntries = await readdir(repoPath);
  } catch {
    // ignore
  }
  const frameworks = FRAMEWORK_HINTS.filter(([re]) => topEntries.some((n) => re.test(n))).map(
    ([, fw]) => fw
  );

  // language counts
  const counts = new Map<string, number>();
  for (const f of files) {
    const lang = LANG_BY_EXT[f.ext];
    if (lang) counts.set(lang, (counts.get(lang) ?? 0) + 1);
  }
  const languages = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([l]) => l);

  // try to detect frameworks from package.json too
  try {
    const pkg = JSON.parse(await readFile(join(repoPath, "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    if (deps["next"]) frameworks.push("Next.js");
    if (deps["express"]) frameworks.push("Express");
    if (deps["fastify"]) frameworks.push("Fastify");
    if (deps["@nestjs/core"]) frameworks.push("NestJS");
    if (deps["react"]) frameworks.push("React");
    if (deps["vue"]) frameworks.push("Vue");
    if (deps["flask"] || deps["@flask"]) frameworks.push("Flask");
  } catch {
    // no package.json — fine
  }

  return {
    files,
    languages: [...new Set(languages)],
    frameworks: [...new Set(frameworks)],
    fileCount: files.length,
  };
}
