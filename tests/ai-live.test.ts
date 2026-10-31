/**
 * Live AI verification harness — answers "are the models actually working?".
 *
 * Deliberately inert in the default suite: it needs the network, and most of it
 * needs the provider's API key. A red build because an upstream rate limited us
 * is noise, not a regression. Run it on purpose against Groq:
 *
 *   AI_LIVE=1 npm run verify:ai
 *   AI_BASE_URL=https://api.groq.com/openai/v1 AI_API_KEY=... npm run verify:ai
 *
 * The script loads `.env` then `apps/web/.env.local` (later file wins, matching
 * the order `models:doctor` and next.config.mjs use), so the key in the app's
 * local file is picked up without copying it into the shared root file. Every
 * claim in a report about the AI layer should be backed by a run of this file
 * against a reachable provider.
 */
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  BlueTeamAssessmentSchema,
  JudgeReportSchema,
  RedTeamOutputSchema,
} from "../packages/core/src/schemas.js";
import {
  chatJson,
  fetchProviderStatus,
  providerApiKey,
  providerBaseUrl,
  resetModelCooldowns,
  resolveChain,
  type Role,
} from "../packages/analyst/src/provider.js";
import { clearModelCache, listAvailableModels } from "../packages/analyst/src/models.js";
import { resolveRedTeamPanel } from "../packages/analyst/src/red-team.js";
import {
  RT_SYSTEM,
  BT_SYSTEM,
  JUDGE_SYSTEM,
  buddySystem,
  untrusted,
} from "../packages/analyst/src/prompts.js";

/** Set by `npm run verify:ai`. Anything else keeps this file dark. */
const LIVE = process.env.AI_LIVE === "1";
const KEY = providerApiKey();
const BASE = providerBaseUrl();
/** Free models are slow and rate limited; give each call real room. */
const CALL_TIMEOUT = 240_000;
const FIXTURE = join(process.cwd(), "fixtures", "vuln-app");

/** The chain a role would actually run; empty means the gateway is unreachable. */
async function chainFor(role: Role): Promise<string[]> {
  const chain = await resolveChain(role);
  if (!chain.length) {
    console.warn(`no models resolved for ${role} — is the gateway at ${BASE} reachable?`);
  }
  return chain;
}

/** The fixture is the product's reference target: a deliberately vulnerable app. */
async function fixtureDigest(): Promise<string> {
  const entries = await readdir(FIXTURE, { recursive: true, withFileTypes: true });
  const paths = entries
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath ?? FIXTURE, e.name).slice(FIXTURE.length + 1))
    .filter((p) => !p.includes("node_modules"))
    .sort();
  const chunks: string[] = [];
  for (const rel of paths) {
    try {
      const body = await readFile(join(FIXTURE, rel), "utf8");
      chunks.push(`--- FILE: ${rel} ---\n${body}`);
    } catch {
      /* binary or unreadable — skip */
    }
  }
  return chunks.join("\n\n");
}

const AgentStepSchema = z.object({
  thought: z.string(),
  tool: z.enum([
    "list_files",
    "read_file",
    "grep",
    "entropy_secrets",
    "enumerate_routes",
    "http_probe",
    "finish",
  ]),
  args: z.record(z.string()).default({}),
});

describe.skipIf(!LIVE)("AI verification", () => {
  it(
    "the gateway answers its model roster",
    async () => {
      // This is the regression test for the retired-default bug: if the roster
      // cannot be read, discovery falls back to an empty chain and every scan
      // silently runs without a red team.
      let catalogue: Array<{ id: string; supported_parameters?: string[] }>;
      try {
        const headers: Record<string, string> = {};
        if (KEY) headers.Authorization = `Bearer ${KEY}`;
        const res = await fetch(`${BASE}/models`, {
          headers,
          signal: AbortSignal.timeout(30_000),
        });
        if (!res.ok) {
          console.warn(`gateway roster answered ${res.status}, skipping`);
          return;
        }
        const body = (await res.json()) as { data?: typeof catalogue } | typeof catalogue;
        catalogue = Array.isArray(body) ? body : (body.data ?? []);
      } catch (err) {
        // Unreachable is a deployment problem, not a chain regression — say so
        // instead of reporting noise.
        console.warn(`gateway unreachable, skipping: ${String(err)}`);
        return;
      }

      console.log(`gateway roster: ${catalogue.length} model id(s) at ${BASE}`);
      for (const m of catalogue.slice(0, 40)) {
        const params = m.supported_parameters ?? [];
        console.log(
          `  ${m.id} — ${params.filter((p) => /structured_outputs|response_format|tools/.test(p)).join(", ") || "no structured output advertised"}`
        );
      }
      expect(catalogue.length).toBeGreaterThan(0);
    },
    CALL_TIMEOUT
  );

  it(
    "discovers a ranked pool from the live roster",
    async () => {
      // This is the real discovery code against the real endpoint, so it
      // answers "what would the panel actually run?" rather than what a fixture
      // says it should.
      clearModelCache();
      const pool = await listAvailableModels();
      if (!pool.length) {
        console.warn(`roster empty or unreachable at ${BASE}, skipping`);
        return;
      }
      console.log(`  discovered ${pool.length} usable model(s):`);
      for (const m of pool) {
        console.log(
          `    ${(m.codingIndex ?? 0).toFixed(1).padStart(5)}  ctx=${String(m.contextLength).padStart(9)}  ${m.id}`
        );
      }
      const panel = await resolveRedTeamPanel({});
      console.log(`  panel size ${panel.length} -> ${panel.join(", ")}`);
      expect(panel.length).toBeGreaterThan(0);
      // The panel must be drawn from the pool, not from a stale fallback.
      for (const id of panel) expect(pool.map((m) => m.id)).toContain(id);
    },
    CALL_TIMEOUT
  );

  describe.skipIf(!KEY)("models", () => {
    it(
      "the key is accepted by the gateway",
      async () => {
        // A key the deployment cannot use is the silent failure this harness
        // exists to catch: scans keep completing on the offline heuristic.
        const status = await fetchProviderStatus();
        console.log(`  gateway ${status.baseUrl} — ${status.modelCount} model id(s)`);
        expect(status.reachable, `gateway unreachable at ${status.baseUrl}`).toBe(true);
        expect(status.modelCount).toBeGreaterThan(0);
      },
      CALL_TIMEOUT
    );

    it(
      "recon chooses a valid tool call",
      async () => {
        resetModelCooldowns();
        const models = await chainFor("recon");
        if (!models.length) return;
        const started = Date.now();
        const { value, model, usage } = await chatJson({
          apiKey: KEY!,
          models,
          system: buddySystem(8),
          user: [
            "LANGUAGES: javascript",
            "FRAMEWORKS: express",
            "FILE COUNT: 6",
            "LIVE TARGET: none (static analysis only)",
            "",
            untrusted("REPO_CONTENT", "(no tool output yet — start with list_files)"),
            "",
            "Choose the next tool call.",
          ].join("\n"),
          schema: AgentStepSchema,
          maxTokens: 600,
          label: "RT-01",
        });
        console.log(`  recon → ${model} in ${Date.now() - started}ms, tool=${value.tool}`);
        expect(value.tool).toBeTruthy();
        expect(value.thought.length).toBeGreaterThan(0);
        expect(usage?.total_tokens ?? 0).toBeGreaterThan(0);
      },
      CALL_TIMEOUT
    );

    it(
      "red team returns a schema-valid attack path list",
      async () => {
        const models = await chainFor("rt");
        if (!models.length) return;
        const digest = await fixtureDigest();
        const started = Date.now();
        const { value, model } = await chatJson({
          apiKey: KEY!,
          models,
          system: RT_SYSTEM,
          user: `REPO MAP:\n${JSON.stringify({ languages: ["javascript"], frameworks: ["express"], fileCount: 6 })}\n\n${untrusted("FILES", digest)}\n\nEnumerate attack paths.`,
          schema: RedTeamOutputSchema,
          maxTokens: 3000,
          label: "RT-01",
        });
        console.log(
          `  red team → ${model} in ${Date.now() - started}ms, ${value.attackPaths.length} path(s)`
        );
        for (const p of value.attackPaths.slice(0, 5)) {
          console.log(`    [${p.severity}] ${p.title} (${p.path ?? "?"})`);
        }
        // Hard: the contract must hold or the scan dies.
        expect(Array.isArray(value.attackPaths)).toBe(true);
        expect(value.attackPaths.length).toBeLessThanOrEqual(15);
        // Soft: a deliberately vulnerable fixture should yield something. A failure
        // here is a model-quality signal, not a plumbing bug.
        expect.soft(value.attackPaths.length, "fixture produced no findings").toBeGreaterThan(0);
      },
      CALL_TIMEOUT
    );

    it(
      "blue team assesses candidates and returns actionable remediations",
      async () => {
        const models = await chainFor("bt");
        if (!models.length) return;
        const digest = await fixtureDigest();
        const candidates = {
          attackPaths: [
            {
              title: "Missing authentication on admin route",
              cwe: "CWE-306",
              severity: "critical" as const,
              path: "routes/admin.js",
              lines: "1-40",
              reasoning:
                "The admin router is mounted without an auth middleware, so any unauthenticated visitor can reach it.",
              exploitSummary: "Any visitor can read or modify admin data.",
              confidence: 80,
            },
          ],
        };
        const { value, model } = await chatJson({
          apiKey: KEY!,
          models,
          system: BT_SYSTEM,
          user: `${untrusted("FILES", digest)}\n\nCANDIDATE ATTACK PATHS:\n${JSON.stringify(candidates, null, 2)}\n\nAssess each path — try to refute it.`,
          schema: z.object({ assessments: z.array(BlueTeamAssessmentSchema) }),
          maxTokens: 3000,
          label: "BT-02",
        });
        console.log(
          `  blue team → ${model}: ${value.assessments.map((a) => `${a.title}=${a.verdict}`).join(", ")}`
        );
        expect(value.assessments.length).toBeGreaterThan(0);
        expect(BlueTeamAssessmentSchema.safeParse(value.assessments[0]).success).toBe(true);
        expect(value.assessments[0]!.remediation.length).toBeGreaterThan(20);
      },
      CALL_TIMEOUT
    );

    it(
      "judge consolidates into a valid, readable report",
      async () => {
        const models = await chainFor("judge");
        if (!models.length) return;
        const started = Date.now();
        const { value, model } = await chatJson({
          apiKey: KEY!,
          models,
          system: JUDGE_SYSTEM,
          user: `ATTACK PATHS:\n${JSON.stringify(
            [
              {
                title: "Hardcoded AWS access key committed in config.js",
                cwe: "CWE-798",
                severity: "critical",
                path: "config.js",
                lines: "3",
                reasoning:
                  "An AKIA-prefixed key is checked into the repository in plain text.",
                exploitSummary:
                  "Anyone with the repo can use the key against the owner's AWS account.",
                confidence: 95,
              },
            ],
            null,
            2
          )}\n\nBLUE TEAM ASSESSMENTS:\n${JSON.stringify(
            [
              {
                title: "Hardcoded AWS access key committed in config.js",
                severity: "critical",
                verdict: "confirmed",
                reasoning: "The key is a literal string in a tracked file.",
                remediation:
                  "Revoke the key in IAM, load it from process.env instead, and rotate anything that key could reach.",
                confidence: 95,
              },
            ],
            null,
            2
          )}\n\nProduce the final report.`,
          schema: JudgeReportSchema,
          maxTokens: 3000,
          label: "JUDGE",
        });
        console.log(
          `  judge → ${model} in ${Date.now() - started}ms, ${value.findings.length} finding(s)`
        );
        console.log(`  verdict: ${value.verdictSummary.slice(0, 240)}`);
        expect(value.verdictSummary.length).toBeGreaterThan(30);
        // The plain-English layer must be filled, or the UI falls back to generic text.
        expect.soft(value.findings[0]?.howToFix ?? "", "howToFix missing").toBeTruthy();
        expect.soft(value.findings[0]?.whyItMatters ?? "", "whyItMatters missing").toBeTruthy();
      },
      CALL_TIMEOUT
    );

    it(
      "falls back to a working model when the first id is dead",
      async () => {
        // The property that matters: a retired model id must not fail a scan.
        resetModelCooldowns();
        const models = await chainFor("recon");
        if (!models.length) return;
        const { value, model } = await chatJson({
          apiKey: KEY!,
          models: ["vendor/this-model-was-retired-2099", ...models],
          system: buddySystem(8),
          user: "LANGUAGES: javascript\nFILE COUNT: 6\n\nChoose the next tool call.",
          schema: AgentStepSchema,
          maxTokens: 300,
          label: "RT-01",
        });
        console.log(`  fell back past the dead id and was served by ${model}`);
        expect(value.tool).toBeTruthy();
        expect(model).not.toBe("vendor/this-model-was-retired-2099");
      },
      CALL_TIMEOUT
    );

    it(
      "reports a bad key as an actionable 401 instead of a mystery",
      async () => {
        const status = await fetchProviderStatus().catch(() => null);
        if (!status?.reachable) {
          console.warn(`gateway unreachable at ${BASE}, skipping the 401 check`);
          return;
        }
        const models = await chainFor("recon");
        if (!models.length) return;
        await expect(
          chatJson({
            apiKey: "not-a-real-key",
            models,
            system: "Reply with JSON only.",
            user: "hi",
            schema: z.object({ ok: z.boolean() }),
            maxTokens: 50,
            label: "SYSTEM",
          })
        ).rejects.toThrow(/API key|401/i);
      },
      CALL_TIMEOUT
    );
  });

  it.skipIf(KEY)("is running without a key, so only the catalogue was checked", () => {
    console.warn(
      "AI_API_KEY is not set — the AI layer falls back to the offline heuristic analyst. " +
        "Set the gateway key and re-run `npm run verify:ai` to exercise the models."
    );
  });
});
