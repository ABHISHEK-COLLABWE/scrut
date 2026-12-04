import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { mapZapAlert } from "../packages/scanners/src/zap";

describe("OWASP ZAP alert mapping", () => {
  it("maps a high-risk alert into a live-dast finding", () => {
    const finding = mapZapAlert(
      {
        pluginid: "40018",
        alert: "SQL Injection",
        description: "The parameter is vulnerable to SQL injection.",
        riskcode: "3",
        confidence: "2",
        cweid: "89",
        url: "https://target.example/search?q=1",
        method: "GET",
        param: "q",
        attack: "' OR 1=1 --",
        evidence: "SQL syntax error",
        solution: "Use parameterized queries.",
      },
      "https://target.example"
    );

    expect(finding).not.toBeNull();
    expect(finding?.tool).toBe("zap");
    expect(finding?.severity).toBe("high");
    expect(finding?.cwe).toBe("CWE-89");
    expect(finding?.path).toBe("/search?q=1");
    expect(finding?.confidence).toBe(70);
    expect(finding?.metadata?.engine).toBe("owasp-zap");
  });

  it("refuses an alert that points outside the scanned origin", () => {
    expect(
      mapZapAlert(
        { alert: "Third-party cookie", riskcode: "1", url: "https://cdn.example/x.js" },
        "https://target.example"
      )
    ).toBeNull();
  });

  it("keeps informational alerts as info, not as a false high", () => {
    const finding = mapZapAlert({
      alert: "Information disclosure",
      riskcode: "0",
      url: "https://target.example/",
    });
    expect(finding?.severity).toBe("info");
  });
});

describe("ZAP wiring", () => {
  const pipeline = readFileSync(
    new URL("../apps/web/src/lib/pipeline/index.ts", import.meta.url),
    "utf8"
  );
  const adapter = readFileSync(
    new URL("../packages/scanners/src/zap.ts", import.meta.url),
    "utf8"
  );

  it("only runs when an operator configured a daemon, and only for URL scans", () => {
    expect(pipeline).toContain('process.env.ZAP_BASE_URL?.trim()');
    expect(pipeline).toContain("if (remoteTarget && process.env.ZAP_BASE_URL");
    expect(pipeline).toContain("scanRes.toolsUsed.push(\"zap\")");
  });

  it("keeps active attack opt-in and bounded", () => {
    expect(adapter).toContain('process.env.ZAP_ACTIVE_SCAN === "1"');
    expect(adapter).toContain("AbortSignal.timeout(this.timeoutMs)");
    expect(adapter).toContain('recurse: "false"');
    expect(adapter).toContain('subtreeOnly: "true"');
  });
});
