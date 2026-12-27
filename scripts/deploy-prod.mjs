#!/usr/bin/env node
/**
 * Deploy production with an automatic safety net.
 *
 *   npm run deploy:prod
 *
 * Flow: deploy → smoke-test the live alias → on failure roll back to the
 * previous production deployment and stop, so production is never left
 * serving a broken build while we fix it and redeploy.
 *
 * What this does NOT roll back, and why that constrains how we ship:
 * Vercel rollback reverts the web app only. Convex functions and schema are
 * deployed separately (npx convex deploy) and are NOT reverted by
 * `vercel rollback`. A web rollback is therefore only safe if every Convex
 * change was backward-compatible with the previous web build — add fields,
 * never remove or rename them in the same step as the code that stops
 * reading the old shape. Ship schema changes in their own commit before the
 * web change that needs them.
 *
 * CI deliberately does not auto-rollback: it runs the smoke suite against
 * production after every merge to main and goes red on failure (see
 * .github/workflows/ci.yml). Rolling back from CI would need a Vercel token
 * in GitHub secrets; a red job plus one local command is the cheaper control.
 *
 * Note: if Zero Downtime Production Deployments is enabled on the project,
 * the alias keeps serving the old deployment until the new one passes the
 * health gate, so smoke-testing the alias here tests the OLD build. In that
 * mode smoke the new deployment's own URL instead (printed by
 * `vercel inspect`) — extend this script when the toggle goes on.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// The Vercel project's Root Directory is "apps/web" relative to the repo root,
// so the CLI must run from the repo root — running it inside apps/web makes
// Vercel look for apps/web/apps/web and the build fails.
const webDir = root;
const smoke = join(root, "scripts", "smoke-prod.mjs");
const indexnow = join(root, "scripts", "indexnow.mjs");

const PROD_URL = "https://orpe.xyz";

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { cwd: webDir, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], ...opts });
}

function die(msg, code = 1) {
  console.error(`\ndeploy: ${msg}`);
  process.exit(code);
}

try {
  run("vercel", ["--version"]);
} catch {
  die("`vercel` CLI not found. Install it and link the project (apps/web/.vercel).");
}

console.log("deploy: deploying to production…");
let out;
try {
  out = run("vercel", ["deploy", "--prod", "--yes"]);
} catch (err) {
  die(
    "build or deploy failed — production was NOT touched and still serves the previous deployment. " +
      "Fix the error above and re-run.",
    err.status ?? 1,
  );
}

// `vercel deploy --prod` prints the production alias last ("Production: <url>").
const urls = out.match(/https:\/\/[^\s]+/g) ?? [];
const prodMatch = /Production:\s*(https:\/\/\S+)/.exec(out);
const alias = (prodMatch?.[1] ?? urls.at(-1))?.replace(/\/$/, "");
if (!alias) {
  die(`could not parse the production URL from the deploy output:\n${out}`);
}
console.log(`deploy: live at ${alias}`);

console.log("deploy: smoke-testing the new deployment…");
const check = spawnSync(process.execPath, [smoke, alias], { stdio: "inherit" });
if (check.status === 0) {
  console.log("\ndeploy: smoke passed — new deployment is live.");
  // IndexNow is a courtesy ping to Bing/Copilot, not a health gate: a failure
  // here must never roll back a healthy deploy.
  const ping = spawnSync(process.execPath, [indexnow, PROD_URL], { stdio: "inherit" });
  if (ping.status !== 0) {
    console.warn("deploy: IndexNow ping failed (non-fatal; Bing will still crawl via the sitemap).");
  }
  process.exit(0);
}

console.error("\ndeploy: smoke FAILED — rolling back to the previous production deployment…");
try {
  run("vercel", ["rollback", "--yes"]);
} catch (err) {
  die(
    "ROLLBACK FAILED. Production may still be serving the broken deployment. " +
      `Run \`vercel rollback\` in apps/web manually, then investigate.`,
    err.status ?? 1,
  );
}

console.log("deploy: re-testing the alias after rollback…");
const recheck = spawnSync(process.execPath, [smoke, PROD_URL], { stdio: "inherit" });
if (recheck.status !== 0) {
  die(`rollback completed but the alias still fails smoke. Check ${PROD_URL} manually.`);
}
die(
  "rolled back successfully — production is healthy again on the previous deployment. " +
    "Fix the failing check and re-run npm run deploy:prod.",
  1,
);
