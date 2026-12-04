import type { RawFinding } from "@scrut/core";

/**
 * OWASP ZAP (Zed Attack Proxy) — live DAST for a public target URL.
 *
 * This adapter talks to a ZAP daemon's JSON API instead of spawning a binary:
 * Vercel has no Java/ZAP install, and the right security topology is a ZAP
 * instance the operator controls (Docker, a sidecar, or a dedicated scanner
 * host). When ZAP_BASE_URL is absent the scanner is skipped and the transcript
 * says so; a green report never pretends a DAST pass ran.
 *
 * Safety rails:
 *   - only the already-validated public target is submitted;
 *   - the spider is subtree-only, so it does not wander onto third-party CDNs;
 *   - active scanning is opt-in (ZAP_ACTIVE_SCAN=1), because it sends attack
 *     payloads and can be disruptive;
 *   - every request is bounded by ZAP_TIMEOUT_MS and the caller's signal.
 */

export interface ZapOptions {
  baseUrl: string;
  apiKey?: string;
  /** Active scan sends attack payloads; disabled unless explicitly opted in. */
  active?: boolean;
  timeoutMs?: number;
  maxAlerts?: number;
}

export interface ZapAlert {
  pluginid?: string | number;
  alert?: string;
  description?: string;
  riskcode?: string | number;
  confidence?: string | number;
  cweid?: string | number;
  wascid?: string | number;
  url?: string;
  method?: string;
  param?: string;
  attack?: string;
  evidence?: string;
  solution?: string;
  reference?: string;
}

export interface ZapRunResult {
  raw: RawFinding[];
  warnings: string[];
}

const DEFAULT_TIMEOUT_MS = 45_000;
const DEFAULT_MAX_ALERTS = 500;
const POLL_MS = 800;

/** Env numbers arrive as strings and are sometimes nonsense; clamp, never NaN. */
function envInt(raw: string | undefined, fallback: number, min: number, max: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.trunc(n)));
}

/** Translate one ZAP alert into Scrut's raw-finding shape. Pure for tests. */
export function mapZapAlert(
  alert: ZapAlert,
  targetOrigin?: string
): RawFinding | null {
  const title = (alert.alert ?? "").trim();
  if (!title) return null;

  const url = alert.url ?? "";
  let path: string | undefined;
  try {
    const parsed = new URL(url);
    if (targetOrigin && parsed.origin !== targetOrigin) return null;
    path = `${parsed.pathname}${parsed.search}`;
  } catch {
    // ZAP occasionally reports a message-level alert with no usable URL.
    path = url || undefined;
  }

  const cweNumber = Number(alert.cweid);
  const risk = Number(alert.riskcode);
  const confidence = Number(alert.confidence);
  const severity: RawFinding["severity"] =
    risk >= 3 ? "high" : risk === 2 ? "medium" : risk === 1 ? "low" : "info";

  const evidence = (alert.evidence ?? "").trim().slice(0, 500);
  const detail = (alert.description ?? "").trim();
  const message = [detail, evidence ? `Evidence: ${evidence}` : ""]
    .filter(Boolean)
    .join("\n\n")
    .slice(0, 2000);

  return {
    tool: "zap",
    ruleId: `zap-${alert.pluginid ?? "alert"}`,
    severity,
    title: title.slice(0, 200),
    message: message || undefined,
    cwe: cweNumber > 0 ? `CWE-${cweNumber}` : undefined,
    path,
    confidence:
      confidence >= 3 ? 90 : confidence === 2 ? 70 : confidence === 1 ? 50 : 30,
    metadata: {
      source: "live-dast",
      engine: "owasp-zap",
      url,
      method: alert.method,
      param: alert.param,
      attack: alert.attack,
      evidence,
      wasc: alert.wascid,
      solution: alert.solution,
      reference: alert.reference,
    },
  };
}

export class ZapScanner {
  readonly name = "zap";
  private readonly base: string;
  private readonly timeoutMs: number;
  private readonly maxAlerts: number;

  constructor(private readonly opts: ZapOptions) {
    this.base = opts.baseUrl.replace(/\/+$/, "");
    this.timeoutMs = opts.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxAlerts = opts.maxAlerts ?? DEFAULT_MAX_ALERTS;
  }

  async available(): Promise<boolean> {
    try {
      const data = await this.json("core", "view", "version", {}, AbortSignal.timeout(3000));
      return typeof data.version === "string";
    } catch {
      return false;
    }
  }

  async attack(targetUrl: string, signal?: AbortSignal): Promise<ZapRunResult> {
    const warnings: string[] = [];
    const deadline = AbortSignal.any([
      ...(signal ? [signal] : []),
      AbortSignal.timeout(this.timeoutMs),
    ]);
    const origin = new URL(targetUrl).origin;

    try {
      const spider = await this.action(
        "spider",
        "scan",
        { url: targetUrl, recurse: "true", subtreeOnly: "true", maxChildren: "20" },
        deadline
      );
      await this.poll("spider", "status", spider.scan, deadline);
    } catch (err) {
      warnings.push(`zap: spider did not finish — ${this.short(err)}`);
    }

    if (this.opts.active) {
      try {
        const active = await this.action(
          "ascan",
          "scan",
          // Exact target only: a shared ZAP instance may hold other sites'
          // trees, and "recurse" there would attack URLs outside this scan.
          // Broad active coverage needs an explicitly scoped context.
          { url: targetUrl, recurse: "false", inScopeOnly: "true" },
          deadline
        );
        await this.poll("ascan", "status", active.scan, deadline);
      } catch (err) {
        warnings.push(`zap: active scan did not finish — ${this.short(err)}`);
      }
    }

    try {
      const alerts = await this.json(
        "alert",
        "view",
        "alerts",
        { baseurl: targetUrl, start: "0", count: String(this.maxAlerts) },
        deadline
      );
      const list = Array.isArray(alerts.alerts) ? (alerts.alerts as ZapAlert[]) : [];
      const seen = new Set<string>();
      const raw: RawFinding[] = [];
      for (const alert of list) {
        const finding = mapZapAlert(alert, origin);
        if (!finding) continue;
        const key = `${finding.ruleId}|${finding.path ?? ""}|${finding.metadata?.param ?? ""}`;
        if (seen.has(key)) continue;
        seen.add(key);
        raw.push(finding);
      }
      return { raw, warnings };
    } catch (err) {
      warnings.push(`zap: alerts could not be read — ${this.short(err)}`);
      return { raw: [], warnings };
    }
  }

  private short(err: unknown): string {
    return String(err instanceof Error ? err.message : err).slice(0, 160);
  }

  private async action(
    component: string,
    name: string,
    params: Record<string, string>,
    signal: AbortSignal
  ): Promise<Record<string, string>> {
    return this.json(component, "action", name, params, signal);
  }

  private async poll(
    component: string,
    name: string,
    id: string | undefined,
    signal: AbortSignal
  ): Promise<void> {
    if (id === undefined) throw new Error("no scan id");
    for (;;) {
      if (signal.aborted) throw new Error("timed out");
      const data = await this.json(component, "view", name, { scanId: id }, signal);
      if (Number(data.status) >= 100) return;
      await sleep(POLL_MS, signal);
    }
  }

  private async json(
    component: string,
    type: "view" | "action",
    name: string,
    params: Record<string, string>,
    signal: AbortSignal
  ): Promise<Record<string, string>> {
    const url = new URL(`${this.base}/JSON/${component}/${type}/${name}/`);
    for (const [key, value] of Object.entries(params)) {
      url.searchParams.set(key, value);
    }
    if (this.opts.apiKey) url.searchParams.set("apikey", this.opts.apiKey);
    const res = await fetch(url, { signal, headers: { accept: "application/json" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    try {
      return JSON.parse(text) as Record<string, string>;
    } catch {
      throw new Error("non-JSON response");
    }
  }
}

/**
 * Run ZAP once when the deployment has configured it. Returns null when there
 * is no ZAP endpoint, so the caller can keep the default transcript clean.
 */
export async function runZapScan(
  targetUrl: string,
  signal?: AbortSignal
): Promise<ZapRunResult | null> {
  const baseUrl = process.env.ZAP_BASE_URL?.trim();
  if (!baseUrl) return null;

  const scanner = new ZapScanner({
    baseUrl,
    apiKey: process.env.ZAP_API_KEY?.trim() || undefined,
    active: process.env.ZAP_ACTIVE_SCAN === "1",
    timeoutMs: envInt(process.env.ZAP_TIMEOUT_MS, DEFAULT_TIMEOUT_MS, 5_000, 300_000),
    maxAlerts: envInt(process.env.ZAP_MAX_ALERTS, DEFAULT_MAX_ALERTS, 1, 2_000),
  });
  if (!(await scanner.available())) {
    return { raw: [], warnings: ["zap: daemon unreachable — DAST skipped"] };
  }
  return scanner.attack(targetUrl, signal);
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error("timed out"));
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error("timed out"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
