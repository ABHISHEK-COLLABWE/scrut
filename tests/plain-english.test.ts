import { describe, expect, it } from "vitest";
import {
  ATTACK_TYPES,
  attackTypeFor,
  enrichFinding,
  heuristicVerdict,
  plainEnglish,
  type Finding,
} from "../packages/core/src/index.js";

const finding = (over: Partial<Finding>): Finding => ({
  severity: "high",
  title: "Something is wrong",
  cwe: null,
  path: "src/app.ts",
  lines: "12",
  source: "sast",
  confidence: 80,
  reasoning: null,
  exploitPath: null,
  remediation: null,
  dedupeKey: "test|1",
  ...over,
});

describe("attackTypeFor", () => {
  it("classifies from CWE before falling back to the title", () => {
    expect(attackTypeFor(finding({ cwe: "CWE-89", title: "whatever" }))).toBe("sql-injection");
    expect(attackTypeFor(finding({ cwe: "CWE-306" }))).toBe("auth-bypass");
    expect(attackTypeFor(finding({ cwe: "CWE-798" }))).toBe("secret-leak");
  });

  it("treats every secrets-source finding as a secret leak", () => {
    expect(attackTypeFor(finding({ source: "secrets", title: "Hardcoded value" }))).toBe("secret-leak");
  });

  it("classifies from the title when there is no CWE", () => {
    expect(attackTypeFor(finding({ title: "SQL injection in the search query" }))).toBe("sql-injection");
    expect(attackTypeFor(finding({ title: "Reflected XSS in profile page" }))).toBe("xss");
    expect(attackTypeFor(finding({ title: "Missing auth on /api/admin" }))).toBe("auth-bypass");
    expect(attackTypeFor(finding({ title: "Unbounded regex causes DoS" }))).toBe("denial-of-service");
  });

  it("always answers with a known attack type", () => {
    const inputs: Array<Partial<Finding>> = [
      {},
      { title: "" },
      { title: "totally unknown thing", cwe: "CWE-9999" },
      { source: "deps", title: "Outdated package" },
    ];
    for (const input of inputs) {
      expect(ATTACK_TYPES).toContain(attackTypeFor(finding(input)));
    }
  });
});

describe("plainEnglish", () => {
  it("names the file and line so the reader can find the code", () => {
    const prose = plainEnglish(finding({ path: "routes/admin.js", lines: "8-20" }));
    expect(prose.whatIsWrong).toContain("routes/admin.js line 8");
  });

  it("never returns an empty field for any attack type", () => {
    for (const attackType of ATTACK_TYPES) {
      const prose = plainEnglish(finding({ title: `title for ${attackType}` }));
      for (const field of [prose.whatIsWrong, prose.whyItMatters, prose.howToFix]) {
        expect(field.trim().length).toBeGreaterThan(20);
      }
    }
  });

  it("prefers the scanner's own remediation over the generic one", () => {
    const prose = plainEnglish(
      finding({ cwe: "CWE-798", remediation: "Rotate the key in IAM and move it to an env var." })
    );
    expect(prose.howToFix).toBe("Rotate the key in IAM and move it to an env var.");
  });

  it("falls back to the finding's own reasoning when nothing classifies", () => {
    const prose = plainEnglish(
      finding({ title: "Odd thing", cwe: null, reasoning: "the handler trusts a header" })
    );
    expect(prose.whatIsWrong).toContain("the handler trusts a header");
  });
});

describe("enrichFinding", () => {
  it("keeps prose the analyst already wrote", () => {
    const enriched = enrichFinding(
      finding({ whatIsWrong: "Analyst text", whyItMatters: "Analyst why", howToFix: "Analyst fix" })
    );
    expect(enriched.whatIsWrong).toBe("Analyst text");
    expect(enriched.whyItMatters).toBe("Analyst why");
    expect(enriched.howToFix).toBe("Analyst fix");
  });

  it("fills in what is missing instead of leaving a bare row", () => {
    const enriched = enrichFinding(finding({ whatIsWrong: "   " }));
    expect(enriched.whatIsWrong.trim().length).toBeGreaterThan(20);
    expect(enriched.attackType).toBeTruthy();
  });
});

describe("heuristicVerdict", () => {
  it("counts severities and names the first fixes", () => {
    const verdict = heuristicVerdict(
      [
        finding({ severity: "critical", title: "Anyone can delete your users" }),
        finding({ severity: "high", title: "Key is committed" }),
        finding({ severity: "medium", title: "Debug mode on" }),
      ],
      82
    );
    expect(verdict).toContain("3 issues found");
    expect(verdict).toContain("1 critical");
    expect(verdict).toContain("82/100");
  });

  it("says so plainly when nothing was found — as a floor, never a certificate", () => {
    const verdict = heuristicVerdict([], 0);
    // The honest posture: a clean scan must not read as a clean bill of health,
    // because every scanner has blind spots and the user cannot tell which
    // were exercised. (This string previously overclaimed: "we attacked your
    // app with our full scanner set".)
    expect(verdict).toMatch(/floor/i);
    expect(verdict).toMatch(/exploitable|clean scan/i);
    expect(verdict).not.toMatch(/full scanner set|guarantee|secure app/i);
  });
});
