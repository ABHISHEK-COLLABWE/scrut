import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * IDOR suite: a signed-in attacker aiming at someone else's scan.
 *
 * A scan id is short and the report behind it is the most sensitive row we
 * hold — file paths, exploit steps, and the credentials the scanner found.
 * The contract these tests pin is behavioural, not a source-text grep: the
 * route answers 404, and the transcript/findings rows are never read.
 */

const h = vi.hoisted(() => {
  const state = {
    userId: null as string | null,
    scan: null as unknown,
    eventsRead: 0,
  };
  const data = {
    scans: { get: vi.fn() },
    events: { listByScan: vi.fn(), listAfter: vi.fn() },
  };
  const scansLib = { getScan: vi.fn() };
  return { state, data, scansLib };
});

vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(async () => ({ userId: h.state.userId })),
  currentUser: vi.fn(async () => null),
}));

vi.mock("@vibesec/db", () => ({ data: h.data }));
vi.mock("@/lib/scans", () => ({ getScan: h.scansLib.getScan }));

const eventsRoute = await import("../apps/web/src/app/api/scans/[id]/events/route");
const summaryRoute = await import("../apps/web/src/app/api/scan-summary/[id]/route");

const victimScan = {
  id: "scan_victim",
  ownerId: "user_victim",
  status: "done",
  sourceName: "https://victim-app.example",
  sourceKind: "url",
  riskScore: 82,
  verdictSummary: "The app leaks its own database credentials.",
  error: null,
  createdAt: new Date("2026-11-01T10:00:00Z"),
  startedAt: new Date("2026-11-01T10:00:00Z"),
  finishedAt: new Date("2026-11-01T10:04:00Z"),
  stats: { panel: ["model-a"], panelSize: 1 },
  findings: [
    {
      id: "finding_secret",
      scanId: "scan_victim",
      severity: "critical",
      title: "Database password committed to the client bundle",
      whatIsWrong: "The service key ships to every browser.",
      whyItMatters: "Anyone can read and write the production database.",
      howToFix: "Move the key to a server-only environment variable.",
      attackType: "Secret exposure",
      cwe: "CWE-798",
      path: "src/lib/supabase.ts",
      lines: "4",
      source: "static",
      confidence: 0.9,
      reasoning: null,
      exploitPath: "Open the JS bundle and copy the key.",
      remediation: null,
      models: ["model-a"],
      corroboration: 1,
      disputed: false,
      disputeReason: null,
    },
  ],
};

function call(route: { GET: (req: Request, ctx: { params: Promise<{ id: string }> }) => Promise<Response> }, id: string) {
  return route.GET(new Request("http://localhost/api"), {
    params: Promise.resolve({ id }),
  });
}

beforeEach(() => {
  h.state.userId = null;
  h.state.scan = victimScan;
  h.state.eventsRead = 0;
  h.data.scans.get.mockReset().mockImplementation(async () => h.state.scan);
  h.data.events.listByScan.mockReset().mockImplementation(async () => {
    h.state.eventsRead++;
    return [];
  });
  h.data.events.listAfter.mockReset().mockResolvedValue([]);
  h.scansLib.getScan.mockReset().mockImplementation(async () => h.state.scan);
});

describe("GET /api/scans/[id]/events", () => {
  it("answers 404 to a signed-in attacker and never reads the transcript", async () => {
    h.state.userId = "user_attacker";

    const res = await call(eventsRoute, "scan_victim");

    expect(res.status).toBe(404);
    expect(await res.text()).toBe("not found");
    expect(h.state.eventsRead).toBe(0);
    expect(h.data.events.listByScan).not.toHaveBeenCalled();
  });

  it("answers 404 to a signed-out caller", async () => {
    const res = await call(eventsRoute, "scan_victim");
    expect(res.status).toBe(404);
    expect(h.state.eventsRead).toBe(0);
  });

  it("answers 404 for an id that does not exist", async () => {
    h.state.userId = "user_attacker";
    h.state.scan = null;

    const res = await call(eventsRoute, "scan_missing");

    expect(res.status).toBe(404);
    expect(h.state.eventsRead).toBe(0);
  });

  it("streams to the owner", async () => {
    h.state.userId = "user_victim";

    const res = await call(eventsRoute, "scan_victim");

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const body = await res.text();
    expect(body).toContain("event: status");
    expect(h.data.events.listByScan).toHaveBeenCalledWith("scan_victim");
  });
});

describe("GET /api/scan-summary/[id]", () => {
  it("answers 404 to an attacker and leaks none of the victim's report", async () => {
    h.state.userId = "user_attacker";

    const res = await call(summaryRoute, "scan_victim");
    const body = await res.text();

    expect(res.status).toBe(404);
    expect(body).not.toContain("victim-app");
    expect(body).not.toContain("src/lib/supabase.ts");
    expect(body).not.toContain("Database password");
  });

  it("answers 404 to a signed-out caller", async () => {
    const res = await call(summaryRoute, "scan_victim");
    expect(res.status).toBe(404);
  });

  it("returns the full report to its owner", async () => {
    h.state.userId = "user_victim";

    const res = await call(summaryRoute, "scan_victim");
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.sourceName).toBe("https://victim-app.example");
    expect(body.findings).toHaveLength(1);
    expect(body.findings[0].id).toBe("finding_secret");
    expect(body.panel).toEqual(["model-a"]);
  });
});

describe("ownsResource", () => {
  it("fails closed on either missing side and on mismatch", async () => {
    const { ownsResource } = await import("../apps/web/src/lib/auth");

    expect(ownsResource(null, "user_a")).toBe(false);
    expect(ownsResource("user_a", null)).toBe(false);
    expect(ownsResource(undefined, undefined)).toBe(false);
    expect(ownsResource("user_a", "user_b")).toBe(false);
    expect(ownsResource("user_a", "user_a")).toBe(true);
  });
});
