import { describe, it, expect } from "vitest";
import { readFile } from "node:fs/promises";

/**
 * The bulk finding delete is the most destructive thing a signed-in user can
 * do to their own data, so the invariants that make it safe are pinned here:
 * auth before delete, ownership inside the WHERE clause, scans preserved, and
 * the control offered only on the surface where "all" means what it says.
 */
async function src(rel: string) {
  return readFile(new URL(rel, import.meta.url), "utf8");
}

describe("bulk finding delete", () => {
  it("refuses unauthenticated callers before touching the database", async () => {
    const route = await src("../apps/web/src/app/api/findings/route.ts");
    const deleteAt = route.indexOf("export async function DELETE");
    const body = route.slice(deleteAt);
    const authAt = body.indexOf("getOwnerId()");
    const wipeAt = body.indexOf("deleteAllFindings(");
    expect(authAt).toBeGreaterThan(-1);
    expect(wipeAt).toBeGreaterThan(authAt);
  });

  it("scopes the delete to the caller's own findings", async () => {
    const lib = await src("../apps/web/src/lib/scans.ts");
    const fnAt = lib.indexOf("export async function deleteAllFindings");
    const body = lib.slice(fnAt, lib.indexOf("export async function disputeFinding"));
    // Ownership belongs in the query, not in a check the caller could skip.
    expect(body).toMatch(/scan:\s*\{\s*ownerId:\s*input\.ownerId\s*\}/);
  });

  it("deletes findings, never the scans that hold the history", async () => {
    const lib = await src("../apps/web/src/lib/scans.ts");
    const fnAt = lib.indexOf("export async function deleteAllFindings");
    const body = lib.slice(fnAt, lib.indexOf("export async function disputeFinding"));
    expect(body).toContain("prisma.finding.deleteMany");
    expect(body).not.toMatch(/prisma\.scan\.delete/);
  });

  it("is offered on the dashboard only, and off by default", async () => {
    const explorer = await src("../apps/web/src/components/FindingsExplorer.tsx");
    expect(explorer).toMatch(/deleteAll = false/);
    const dashboard = await src("../apps/web/src/app/dashboard/DashboardView.tsx");
    expect(dashboard).toContain("deleteAll={props.canDelete ?? false}");
  });
});
