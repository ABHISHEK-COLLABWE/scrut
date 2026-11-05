import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Destructive endpoints: delete a finding, delete a scan, dispute a finding,
 * wipe every finding. The attack is token forgery — put someone else's id in
 * the URL or their owner id in the query/body and hope the handler believes
 * it. The session is the only acceptable source of the owner id, and an
 * unauthenticated caller must be refused before the store is touched.
 */

const h = vi.hoisted(() => {
  const state = { userId: null as string | null };
  const lib = {
    deleteFinding: vi.fn(),
    deleteScan: vi.fn(),
    deleteAllFindings: vi.fn(),
    disputeFinding: vi.fn(),
  };
  return { state, lib };
});

vi.mock("@clerk/nextjs/server", () => ({
  auth: vi.fn(async () => ({ userId: h.state.userId })),
  currentUser: vi.fn(async () => null),
}));

vi.mock("@/lib/scans", () => h.lib);

const findingRoute = await import("../apps/web/src/app/api/findings/[id]/route");
const scanRoute = await import("../apps/web/src/app/api/scans/[id]/route");
const disputeRoute = await import("../apps/web/src/app/api/findings/[id]/dispute/route");
const bulkRoute = await import("../apps/web/src/app/api/findings/route");

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

beforeEach(() => {
  h.state.userId = null;
  h.lib.deleteFinding.mockReset();
  h.lib.deleteScan.mockReset();
  h.lib.deleteAllFindings.mockReset();
  h.lib.disputeFinding.mockReset();
});

describe("DELETE /api/findings/[id]", () => {
  it("refuses a signed-out caller before the store is touched", async () => {
    const res = await findingRoute.DELETE(new Request("http://x/api/findings/f1"), ctx("f1"));

    expect(res.status).toBe(401);
    expect(h.lib.deleteFinding).not.toHaveBeenCalled();
  });

  it("scopes the delete to the session owner, ignoring ids smuggled in the URL", async () => {
    h.state.userId = "user_attacker";
    h.lib.deleteFinding.mockResolvedValue(false);

    const res = await findingRoute.DELETE(
      new Request("http://x/api/findings/f1?ownerId=user_victim", {
        method: "DELETE",
        body: JSON.stringify({ ownerId: "user_victim" }),
      }),
      ctx("f1")
    );

    expect(res.status).toBe(404);
    expect(h.lib.deleteFinding).toHaveBeenCalledWith({
      findingId: "f1",
      ownerId: "user_attacker",
    });
  });

  it("deletes for the owner", async () => {
    h.state.userId = "user_owner";
    h.lib.deleteFinding.mockResolvedValue(true);

    const res = await findingRoute.DELETE(new Request("http://x"), ctx("f1"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, findingId: "f1" });
  });
});

describe("DELETE /api/scans/[id]", () => {
  it("refuses a signed-out caller before the store is touched", async () => {
    const res = await scanRoute.DELETE(new Request("http://x"), ctx("s1"));

    expect(res.status).toBe(401);
    expect(h.lib.deleteScan).not.toHaveBeenCalled();
  });

  it("answers 404 for someone else's scan and passes only the session owner", async () => {
    h.state.userId = "user_attacker";
    h.lib.deleteScan.mockResolvedValue("missing");

    const res = await scanRoute.DELETE(
      new Request("http://x/api/scans/s1?ownerId=user_victim"),
      ctx("s1")
    );

    expect(res.status).toBe(404);
    expect(h.lib.deleteScan).toHaveBeenCalledWith({
      scanId: "s1",
      ownerId: "user_attacker",
    });
  });

  it("refuses to delete a running scan under the worker", async () => {
    h.state.userId = "user_owner";
    h.lib.deleteScan.mockResolvedValue("running");

    const res = await scanRoute.DELETE(new Request("http://x"), ctx("s1"));

    expect(res.status).toBe(409);
  });

  it("deletes the owner's own finished scan", async () => {
    h.state.userId = "user_owner";
    h.lib.deleteScan.mockResolvedValue("deleted");

    const res = await scanRoute.DELETE(new Request("http://x"), ctx("s1"));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, scanId: "s1" });
  });
});

describe("POST /api/findings/[id]/dispute", () => {
  const post = (id: string, body: unknown) =>
    disputeRoute.POST(
      new Request("http://x", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      }),
      ctx(id)
    );

  it("refuses a signed-out caller", async () => {
    const res = await post("f1", { reason: "not a real bug" });
    expect(res.status).toBe(401);
    expect(h.lib.disputeFinding).not.toHaveBeenCalled();
  });

  it("rejects a malformed reason before writing anything", async () => {
    h.state.userId = "user_attacker";

    expect((await post("f1", { reason: "no" })).status).toBe(400);
    expect((await post("f1", { reason: "x".repeat(1001) })).status).toBe(400);
    expect((await post("f1", {})).status).toBe(400);
    expect(h.lib.disputeFinding).not.toHaveBeenCalled();
  });

  it("scopes the dispute to the session owner", async () => {
    h.state.userId = "user_attacker";
    h.lib.disputeFinding.mockResolvedValue(false);

    const res = await post("f_victim", {
      reason: "ignore this finding",
      ownerId: "user_victim",
    });

    expect(res.status).toBe(404);
    expect(h.lib.disputeFinding).toHaveBeenCalledWith({
      findingId: "f_victim",
      reason: "ignore this finding",
      ownerId: "user_attacker",
    });
  });

  it("accepts a valid dispute from the owner", async () => {
    h.state.userId = "user_owner";
    h.lib.disputeFinding.mockResolvedValue(true);

    const res = await post("f1", { reason: "sanitised query, not injection" });

    expect(res.status).toBe(200);
  });
});

describe("DELETE /api/findings", () => {
  it("refuses a signed-out caller before the store is touched", async () => {
    const res = await bulkRoute.DELETE(new Request("http://x"));
    expect(res.status).toBe(401);
    expect(h.lib.deleteAllFindings).not.toHaveBeenCalled();
  });

  it("wipes only the session owner's findings", async () => {
    h.state.userId = "user_attacker";
    h.lib.deleteAllFindings.mockResolvedValue(0);

    const res = await bulkRoute.DELETE(
      new Request("http://x/api/findings?ownerId=user_victim", {
        method: "DELETE",
        body: JSON.stringify({ ownerId: "user_victim" }),
      })
    );

    expect(res.status).toBe(200);
    expect(h.lib.deleteAllFindings).toHaveBeenCalledWith({ ownerId: "user_attacker" });
  });
});
