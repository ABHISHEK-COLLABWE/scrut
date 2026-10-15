import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  auditFileSet,
  isWebProject,
  type PresenceAudit,
  type PresenceFile,
} from "./presence.js";

/**
 * Filesystem adapter for the presence engine — the only side of the module
 * that touches disk. Kept separate from `presence.ts` (pure) so client code
 * can import the types and prompt builders without dragging `node:fs` into
 * the browser bundle.
 */

/** Files worth reading for presence checks — pages, config, entry HTML, client code. */
const PRESENCE_READ_LIMIT = 400;
const PRESENCE_FILE_BYTES = 400_000;

const NOT_WEB_AUDIT: PresenceAudit = {
  applicable: false,
  skipReason:
    "This project does not look like a web application (no app router, public folder, or HTML entry) — presence checks only make claims about web apps, so they were skipped rather than guessed.",
  recommendations: [],
};

export async function runPresenceAudit(
  repoPath: string,
  paths: string[]
): Promise<PresenceAudit> {
  if (!isWebProject(paths)) return NOT_WEB_AUDIT;

  const wanted = paths
    .filter(
      (p) =>
        p.endsWith(".html") ||
        /(^|\/)(layout|_document|index)\.(tsx?|jsx|astro)$/.test(p) ||
        /sitemap.*\.(xml|ts|js)$/.test(p) ||
        /robots\.txt$|robots\.ts$|llms\.txt$|favicon\.(ico|png|svg)$/.test(p) ||
        /\.(js|jsx|ts|tsx)$/.test(p)
    )
    .slice(0, PRESENCE_READ_LIMIT);

  const files: PresenceFile[] = [];
  for (const p of wanted) {
    const full = join(repoPath, p);
    const st = await stat(full).catch(() => null);
    if (!st || st.size > PRESENCE_FILE_BYTES) continue;
    const text = await readFile(full, "utf8").catch(() => null);
    if (text !== null) files.push({ path: p, text });
  }

  return auditFileSet(files);
}
