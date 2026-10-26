/**
 * `npm run models:doctor` — answers "what will a scan actually use, and why?".
 *
 * The AI layer has three sources of truth that can disagree: the env pins an
 * operator sets, the live free-model catalogue, and the static chain shipped in
 * openrouter.ts. When they drift the product degrades quietly — a retired id
 * burns an attempt on every call, a panel larger than the pool double-seats a
 * family and calls it corroboration, and a key the server cannot see turns every
 * scan heuristic without saying so. None of that shows up in a scan report.
 *
 * So this prints the resolved state instead of the configured state, and exits
 * non-zero when something is actually broken:
 *
 *   npm run models:doctor             # catalogue, pool, panel, chains — no API calls
 *   npm run models:doctor -- --probe  # also send one tiny completion per panel seat
 *
 * Read-only: it never writes, and its only cost is the catalogue fetch plus one
 * cheap call per probe.
 */
import { config as loadEnv } from "dotenv";
import { z } from "zod";
import {
  DEFAULT_MODEL_CHAIN,
  OpenRouterError,
  chatJson,
  fetchKeyStatus,
  makeChainResolver,
  resolveChain,
  type Role,
} from "../packages/analyst/src/openrouter.js";
import {
  familyOf,
  fetchCatalogue,
  panelDiversity,
  panelSize,
  resolveModelPool,
  surveyFreeModels,
} from "../packages/analyst/src/models.js";
import { resolveRedTeamPanel } from "../packages/analyst/src/red-team.js";

// Same precedence the web app gets after next.config.mjs loads the monorepo
// root file: a real process variable wins, then the app's local file, then the
// repo's shared .env. Anything already in the environment is left alone.
loadEnv({ path: ["apps/web/.env.local", ".env"], quiet: true });

const PROBE = process.argv.includes("--probe");
const HELP = process.argv.includes("--help") || process.argv.includes("-h");

const C = process.stdout.isTTY
  ? { dim: "\u001b[2m", bold: "\u001b[1m", red: "\u001b[31m", green: "\u001b[32m", yellow: "\u001b[33m", reset: "\u001b[0m" }
  : { dim: "", bold: "", red: "", green: "", yellow: "", reset: "" };

const problems: string[] = [];
const heading = (text: string): void => console.log(`\n${C.bold}${text}${C.reset}`);
const pad = (s: string, n: number): string => (s.length >= n ? s : s + " ".repeat(n - s.length));
const ctx = (n: number): string => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

function env(name: string): string {
  return (process.env[name] ?? "").trim();
}

const ROLES: Role[] = ["recon", "rt", "bt", "judge"];

async function main(): Promise<void> {
  if (HELP) {
    console.log(`models:doctor — report the resolved AI configuration.

  npm run models:doctor              catalogue, pool, panel, per-role chains
  npm run models:doctor -- --probe   also send one tiny completion per panel seat

Exits 1 when a configured model id is missing from the catalogue, or when the
key is present but rejected.`);
    return;
  }

  console.log(`${C.bold}Model doctor${C.reset}`);
  console.log(`${C.dim}${new Date().toISOString()}${C.reset}`);

  // ---- configuration ------------------------------------------------------
  const size = panelSize();
  heading("configuration");
  console.log(`  ANALYST_MODE       ${env("ANALYST_MODE") || "buddy (default)"}`);
  console.log(`  PANEL_SIZE         ${size === Number.MAX_SAFE_INTEGER ? "all" : size}  ${C.dim}(PANEL_SIZE=${env("PANEL_SIZE") || "unset"})${C.reset}`);
  console.log(`  PANEL_CONCURRENCY  ${env("PANEL_CONCURRENCY") || "4"}  ${C.dim}(PANEL_CONCURRENCY)${C.reset}`);
  console.log(`  MODEL_MIN_CONTEXT  ${env("MODEL_MIN_CONTEXT") || "100000"}  ${C.dim}(MODEL_MIN_CONTEXT)${C.reset}`);
  console.log(`  AI_TIMEOUT_MS      ${env("AI_TIMEOUT_MS") || "90000"}`);
  console.log(`  BUDDY_MAX_TURNS    ${env("BUDDY_MAX_TURNS") || "8"}`);

  // ---- the key ------------------------------------------------------------
  // Reported as the app sees it. A key in .env that the server never loaded is
  // the failure mode this whole line exists to catch: every scan silently runs
  // the offline heuristic instead.
  heading("key");
  const key = env("OPENROUTER_API_KEY");
  if (!key) {
    console.log(`  ${C.yellow}!${C.reset} OPENROUTER_API_KEY is not set — scans run the offline heuristic`);
    problems.push("no OPENROUTER_API_KEY");
  } else {
    try {
      const status = await fetchKeyStatus(key);
      const allowance =
        status.freeDailyRemaining === null
          ? "no free-model daily cap reported"
          : `${status.freeDailyRemaining}/${status.freeDailyLimit ?? "?"} free requests left today`;
      console.log(`  ${C.green}✓${C.reset} accepted · ${status.isFreeTier ? "free tier" : "paid tier"} · ${allowance}`);
      const perScan = Number(env("BUDDY_MAX_TURNS") || 8) + (size === Number.MAX_SAFE_INTEGER ? 0 : size) + 2;
      if (status.freeDailyRemaining !== null && status.freeDailyRemaining >= 0) {
        console.log(`  ${C.dim}a buddy-mode scan costs about ${perScan} calls, so this allowance buys ~${Math.max(0, Math.floor(status.freeDailyRemaining / perScan))} more${C.reset}`);
      }
    } catch (err) {
      const detail = String(err instanceof Error ? err.message : err).slice(0, 200);
      console.log(`  ${C.red}✗${C.reset} rejected — ${detail}`);
      problems.push("OPENROUTER_API_KEY rejected by the API");
    }
  }

  // ---- catalogue ----------------------------------------------------------
  const catalogue = await fetchCatalogue();
  if (!catalogue.length) {
    console.log(`\n${C.red}✗${C.reset} could not read the OpenRouter catalogue — nothing else can be resolved`);
    process.exitCode = 1;
    return;
  }
  const survey = surveyFreeModels(catalogue);
  const ids = new Set(catalogue.map((m) => m.id));

  heading("catalogue");
  console.log(`  ${survey.total} entries · ${survey.free} free · ${C.bold}${survey.models.length} usable${C.reset}  ${C.dim}(>=${ctx(survey.minContext)} ctx, JSON output, text only)${C.reset}`);
  const rejected = Object.entries(survey.rejected)
    .filter(([, n]) => n > 0)
    .map(([reason, n]) => `${n} ${reason}`);
  if (rejected.length) console.log(`  ${C.dim}rejected: ${rejected.join(", ")}${C.reset}`);

  // ---- pool ---------------------------------------------------------------
  heading(`pool ${C.dim}(best first, ${survey.models.length} models / ${new Set(survey.models.map((m) => familyOf(m.id))).size} families)${C.reset}`);
  if (!survey.models.length) {
    console.log(`  ${C.red}✗${C.reset} no usable free model — calls fall back to the static chain`);
    problems.push("empty free-model pool");
  }
  survey.models.forEach((m, i) => {
    const json = m.structured ? "json+structured" : "json";
    console.log(
      `  ${pad(String(i + 1), 2)} ${pad(m.id, 46)} ${pad(m.codingIndex === null ? "—" : m.codingIndex.toFixed(1), 6)} ${pad(ctx(m.contextLength), 5)} ${json}`
    );
  });

  // ---- panel --------------------------------------------------------------
  const panel = await resolveRedTeamPanel();
  const diversity = panelDiversity(panel);
  heading(`red-team panel ${C.dim}(resolved: ${panel.length} of ${size === Number.MAX_SAFE_INTEGER ? "all" : size} requested)${C.reset}`);
  panel.forEach((id, i) => console.log(`  ${pad(String(i + 1), 2)} ${id}`));
  if (!panel.length) {
    console.log(`  ${C.red}✗${C.reset} panel is empty`);
    problems.push("empty red-team panel");
  }
  const duplicateNote =
    survey.models.length < panel.length
      ? `the pool only has ${survey.models.length} model(s)`
      : `${diversity.repeats.length} seat(s) repeat a family`;
  if (diversity.repeats.length) {
    console.log(`  ${C.yellow}!${C.reset} not fully family-diverse — ${duplicateNote}: ${diversity.repeats.join(", ")}`);
    console.log(`    ${C.dim}two checkpoints of one family agreeing is weaker evidence than two families agreeing; the report labels it as such${C.reset}`);
  }
  if (survey.models.length && panel.length && diversity.families.length < panel.length) {
    console.log(`  ${C.dim}panel spans ${diversity.families.length} families: ${diversity.families.join(", ")}${C.reset}`);
  }

  // ---- per-role chains ----------------------------------------------------
  // `rt` is the panel above, not a chain: the red team runs one independent
  // model per seat, deliberately without fallbacks.
  const resolver = makeChainResolver(env("OPENROUTER_MODEL") || undefined);
  const bound = await resolveModelPool({});
  heading("roles");
  for (const role of ROLES) {
    const pinned = resolver(role);
    const isPinned = pinned !== DEFAULT_MODEL_CHAIN;
    if (role === "rt") {
      console.log(`  ${pad(role, 6)} panel above (${panel.length} seats, no fallbacks)`);
      continue;
    }
    const chain = isPinned ? pinned : await resolveChain(role);
    const label = isPinned ? "pinned" : `discovered pool, ${chain.length} deep`;
    console.log(`  ${pad(role, 6)} ${label}`);
    if (isPinned) console.log(`         ${C.dim}${chain.join(" → ")}${C.reset}`);
  }
  if (!bound.length) console.log(`  ${C.yellow}!${C.reset} discovered pool is empty — roles fall back to the static chain`);

  // ---- every id that could be called, checked against the catalogue -------
  heading("chain check");
  const toCheck = new Map<string, string[]>();
  const add = (id: string, source: string): void => {
    toCheck.set(id, [...(toCheck.get(id) ?? []), source]);
  };
  for (const role of ROLES) {
    if (role === "rt") continue;
    const pinned = resolver(role);
    const chain = pinned !== DEFAULT_MODEL_CHAIN ? pinned : bound;
    for (const id of chain) add(id, `role ${role}`);
  }
  for (const id of panel) add(id, "panel");
  for (const id of DEFAULT_MODEL_CHAIN) add(id, "DEFAULT_MODEL_CHAIN");

  let dead = 0;
  for (const [id, sources] of toCheck) {
    if (ids.has(id)) {
      const listing = catalogue.find((m) => m.id === id);
      const note = id.startsWith("openrouter/")
        ? "router id — OpenRouter chooses the model, so a call it serves is not attributable"
        : `${ctx(listing?.context_length ?? 0)} ctx`;
      console.log(`  ${C.green}✓${C.reset} ${pad(id, 46)} ${C.dim}${note}${C.reset}`);
    } else {
      dead++;
      console.log(`  ${C.red}✗${C.reset} ${pad(id, 46)} ${C.red}not in the catalogue${C.reset} ${C.dim}(${sources.join(", ")})${C.reset}`);
    }
  }
  if (dead) problems.push(`${dead} configured model id(s) no longer exist`);

  // ---- live probe ---------------------------------------------------------
  if (PROBE && key && panel.length) {
    heading("live probe (one tiny completion per panel seat)");
    let answered = 0;
    for (const model of panel) {
      const started = Date.now();
      try {
        await chatJson({
          apiKey: key,
          models: [model],
          system: "Reply with JSON only.",
          user: 'Reply exactly {"ok":true}',
          schema: z.object({ ok: z.boolean() }),
          maxTokens: 40,
          temperature: 0,
          timeoutMs: 90_000,
          label: "PROBE",
        });
        answered++;
        console.log(`  ${C.green}✓${C.reset} ${pad(model, 46)} ${Date.now() - started}ms`);
      } catch (err) {
        // The reason lives in `detail` (one line per attempt), not in the
        // summary message — a 429 and a retired id look identical without it.
        const detail =
          err instanceof OpenRouterError && err.detail.length
            ? err.detail[err.detail.length - 1]!
            : String(err instanceof Error ? err.message : err);
        // The aggregate error carries no status (it summarises a whole chain),
        // so the status comes from the attempt line it recorded.
        const status =
          (err instanceof OpenRouterError && err.status) ||
          Number(/openrouter (\d{3}):/.exec(detail)?.[1]) ||
          undefined;
        const reason = detail.replace(`${model}: `, "").replace(/^openrouter \d{3}: /, "");
        console.log(
          `  ${C.red}✗${C.reset} ${pad(model, 46)} ${Date.now() - started}ms${status ? ` ${C.red}${status}${C.reset}` : ""} ${C.dim}${reason.slice(0, 120)}${C.reset}`
        );
        // 400/402/404 mean the model exists in the catalogue but this request
        // can never succeed — a retired id, no credit, or an endpoint that
        // refuses our payload (seen live: minimax rejects `reasoning: disabled`).
        // 429/5xx/timeouts are the free tier being the free tier: report them,
        // but do not fail the check on a bad minute.
        if (status === 400 || status === 402 || status === 404) {
          problems.push(`${model} is listed but this call shape fails (${status}): ${reason.slice(0, 120)}`);
        }
      }
    }
    console.log(`  ${C.dim}${answered} of ${panel.length} panel seats answered${C.reset}`);
  }

  // ---- verdict ------------------------------------------------------------
  heading(problems.length ? "problems" : "verdict");
  if (!problems.length) {
    console.log(`  ${C.green}✓${C.reset} every configured id exists; panel, pool and roles agree`);
  } else {
    for (const p of problems) console.log(`  ${C.red}✗${C.reset} ${p}`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`${C.red}models:doctor failed:${C.reset} ${err instanceof Error ? err.stack ?? err.message : String(err)}`);
  process.exitCode = 1;
});
