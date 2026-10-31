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
    // The owner travels into the mutation; it never deletes by id alone.
    expect(body).toContain("data.findings.deleteAllForOwner(input.ownerId)");

    // Convex has no cascading WHERE clause — the mutation itself walks the
    // owner's scans and only deletes findings under those scan ids.
    const fn = await src("../convex/functions/findings.ts");
    const mutation = fn.slice(
      fn.indexOf("export const deleteAllForOwner"),
      fn.indexOf("export const dispute")
    );
    expect(mutation).toContain('withIndex("by_owner_created"');
    expect(mutation).toContain('q.eq("ownerId", ownerId)');
  });

  it("deletes findings, never the scans that hold the history", async () => {
    const lib = await src("../apps/web/src/lib/scans.ts");
    const fnAt = lib.indexOf("export async function deleteAllFindings");
    const body = lib.slice(fnAt, lib.indexOf("export async function disputeFinding"));
    expect(body).toContain("data.findings.deleteAllForOwner");
    expect(body).not.toContain("data.scans.delete");

    // The mutation only touches finding rows — scans survive the sweep.
    const fn = await src("../convex/functions/findings.ts");
    const mutation = fn.slice(
      fn.indexOf("export const deleteAllForOwner"),
      fn.indexOf("export const dispute")
    );
    expect(mutation).not.toContain('ctx.db.delete(scan._id)');
    expect(mutation).not.toContain('ctx.db.patch(scan._id');
  });

  it("is offered on the dashboard only, and off by default", async () => {
    const explorer = await src("../apps/web/src/components/FindingsExplorer.tsx");
    expect(explorer).toMatch(/deleteAll = false/);
    const dashboard = await src("../apps/web/src/app/dashboard/DashboardView.tsx");
    expect(dashboard).toContain("deleteAll={props.canDelete ?? false}");
  });
});
