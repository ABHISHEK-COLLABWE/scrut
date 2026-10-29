import { describe, expect, it, vi } from "vitest";
import { chatJson, resetModelCooldowns } from "../packages/analyst/src/openrouter.js";
import { heuristicVerdict } from "../packages/core/src/plain-english.ts";
import type { AnalystEvent } from "../packages/analyst/src/interface.js";

/**
 * Regression tests for two user-visible failures:
 *
 * 1. Model plumbing (retries, fallbacks, schema repairs, per-member panel
 *    failures) used to be written into the user-facing scan transcript. The
 *    contract now is: emitters mark those events `internal: true`, and the
 *    pipeline's emit bridge drops them from the transcript (server log only).
 * 2. A zero-finding scan used to read as a clean bill of health. The copy must
 *    always frame a clean result as a floor, never a certificate.
 */

/** Mirrors the emit bridge in apps/web/src/lib/pipeline/index.ts. */
function transcriptOf(events: AnalystEvent[]): { transcript: AnalystEvent[]; internal: AnalystEvent[] } {
  const transcript: AnalystEvent[] = [];
  const internal: AnalystEvent[] = [];
  for (const e of events) {
    if (e.internal) internal.push(e);
    else transcript.push(e);
  }
  return { transcript, internal };
}

describe("internal plumbing never reaches the user transcript", () => {
  it("marks model retry chatter as internal", async () => {
    // Cooldowns are process-wide by design; a previous test must not make this
    // one skip the model it means to exercise.
    resetModelCooldowns();
    // Point fetch at an endpoint that fails transiently so chatJson emits a
    // retry event, then give up before it ever succeeds.
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("overloaded", { status: 503 }));
    const events: AnalystEvent[] = [];
    try {
      await chatJson({
        apiKey: "test-key",
        models: ["test/model-a"],
        system: "Reply with JSON only.",
        user: "hi",
        schema: (await import("zod")).z.object({ ok: (await import("zod")).z.boolean() }),
        maxTokens: 50,
        label: "RT-01",
        timeoutMs: 1_000,
        onEvent: (e) => events.push(e),
      });
    } catch {
      /* every model failed — expected */
    } finally {
      fetchMock.mockRestore();
    }

    const { transcript, internal } = transcriptOf(events);
    expect(internal.length).toBeGreaterThan(0);
    // The retry line carries provider ids and backoff maths — that must be the
    // part that gets suppressed.
    expect(internal.some((e) => /retry \d\/\d/.test(e.message))).toBe(true);
    // And none of it may leak into what the user sees.
    for (const e of transcript) {
      expect(e.message).not.toMatch(/retry \d\/\d|falling back|failed schema validation/);
    }
  });

  it("marks fallback chatter as internal", async () => {
    resetModelCooldowns();
    // First model 404s (permanent), second would work but is cut off by the
    // abort — enough to force the "falling back" event.
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (body?.model === "test/model-a") {
        return new Response(JSON.stringify({ error: { message: "no such model" } }), { status: 404 });
      }
      throw new DOMException("aborted", "AbortError");
    });
    const events: AnalystEvent[] = [];
    try {
      await chatJson({
        apiKey: "test-key",
        models: ["test/model-a", "test/model-b"],
        system: "Reply with JSON only.",
        user: "hi",
        schema: (await import("zod")).z.object({ ok: (await import("zod")).z.boolean() }),
        maxTokens: 50,
        label: "RT-01",
        timeoutMs: 1_000,
        onEvent: (e) => events.push(e),
      });
    } catch {
      /* expected: chain exhausted */
    } finally {
      fetchMock.mockRestore();
    }

    const { transcript, internal } = transcriptOf(events);
    expect(internal.some((e) => /falling back/.test(e.message))).toBe(true);
    for (const e of transcript) {
      expect(e.message).not.toMatch(/falling back|unusable/);
    }
  });

  it("sits the whole model family out on a rate-limit storm", async () => {
    // Free-tier 429s arrive in family-sized bursts (both gemma ids fell within
    // a minute in a live storm). The walk must not retry a sibling id of a
    // family that just 429'd: it is the same upstream bucket. The thrown
    // error's detail lines are the observable: the sibling shows up only as
    // "skipped (cooling down…)", never as a real attempt.
    resetModelCooldowns();
    let calls = 0;
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      calls += 1;
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (body?.model === "fam/x") {
        return new Response(
          JSON.stringify({ error: { message: "rate limited upstream" } }),
          { status: 429 }
        );
      }
      throw new DOMException("aborted", "AbortError");
    });
    try {
      await chatJson({
        apiKey: "test-key",
        models: ["fam/x", "other/y", "fam/z"],
        system: "Reply with JSON only.",
        user: "hi",
        schema: (await import("zod")).z.object({ ok: (await import("zod")).z.boolean() }),
        maxTokens: 50,
        label: "RT-01",
        timeoutMs: 1_000,
      });
    } catch (err) {
      // detail carries one line per attempted/skipped model; the headline
      // message alone lists only the ids.
      const detail = String(
        (err as Error & { detail?: string[] }).detail?.join("\n") ?? err
      );
      // fam/x: attempted for real (three transient-style tries then failure).
      expect(detail).toMatch(/fam\/x: openrouter 429/);
      // fam/z: skipped on cooldown without a single fetch against it…
      expect(detail).toMatch(/fam\/z: skipped \(cooling down after an earlier failure\)/);
      // …and every real request the walk made belonged to fam/x or other/y,
      // never fam/z: 3 tries against fam/x, 3 against other/y.
      expect(calls).toBe(6);
    } finally {
      fetchMock.mockRestore();
    }
  });

  it("keeps attack-work events user-visible", async () => {
    // A successful call emits no events itself, so verify the classifier with
    // a representative mix instead of a live call.
    const events: AnalystEvent[] = [
      { agent: "RT-01", level: "info", message: "Enumerating attack paths across 3 independent model(s)" },
      { agent: "RT-01", level: "success", message: "Proposed 4 distinct attack path(s) for verification" },
      { agent: "BT-02", level: "info", message: "Verifying proposed attack paths against code" },
      { agent: "JUDGE", level: "success", message: "Final report ready — risk score 50/100, 2 finding(s)" },
      { agent: "SYSTEM", level: "warn", message: "RT-01: x/y returned 429 — retry 1/2 in 620ms", internal: true },
      { agent: "RT-01", level: "warn", message: "red team panel: m/n produced nothing — boom", internal: true },
    ];
    const { transcript, internal } = transcriptOf(events);
    expect(transcript.map((e) => e.message)).toEqual([
      "Enumerating attack paths across 3 independent model(s)",
      "Proposed 4 distinct attack path(s) for verification",
      "Verifying proposed attack paths against code",
      "Final report ready — risk score 50/100, 2 finding(s)",
    ]);
    expect(internal).toHaveLength(2);
  });
});

describe("clean-scan copy stays honest", () => {
  it("never claims a clean bill of health", () => {
    const verdict = heuristicVerdict([], 0);
    expect(verdict).toMatch(/floor/i);
    expect(verdict).not.toMatch(/we attacked your app|full scanner set/i);
  });

  it("still reports findings normally", () => {
    const finding = {
      severity: "critical" as const,
      title: "RCE via eval()",
      cwe: "CWE-95",
      path: "server.js",
      lines: "10",
      source: "sast" as const,
      confidence: 95,
      dedupeKey: "sast:CWE-95:server.js:10",
    };
    const verdict = heuristicVerdict([finding], 50);
    expect(verdict).toContain("1 issue found");
    expect(verdict).toContain("1 critical");
  });
});
