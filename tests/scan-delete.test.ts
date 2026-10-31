import { describe, it, expect } from "vitest";
import { readFile } from "node:fs/promises";

/**
 * Deleting a scan is the broadest destructive action in the product — the
 * report, findings, events and archived upload all go with it. These pin the
 * rules that keep it safe: auth before delete, ownership in the WHERE clause,
 * a running scan refused rather than pulled out from under the worker, and a
 * control that is only offered where it can succeed.
 */
async function src(rel: string) {
  return readFile(new URL(rel, import.meta.url), "utf8");
}

describe("scan delete", () => {
  it("refuses unauthenticated callers before touching the database", async () => {
    const route = await src("../apps/web/src/app/api/scans/[id]/route.ts");
    const body = route.slice(route.indexOf("export async function DELETE"));
    const authAt = body.indexOf("getOwnerId()");
    const deleteAt = body.indexOf("deleteScan(");
    expect(authAt).toBeGreaterThan(-1);
    expect(deleteAt).toBeGreaterThan(authAt);
  });

  it("answers 409 for a scan that is still running", async () => {
    const route = await src("../apps/web/src/app/api/scans/[id]/route.ts");
    expect(route).toContain('result === "running"');
    expect(route).toMatch(/status:\s*409/);
  });

  it("scopes the delete to the caller and to finished scans", async () => {
    const lib = await src("../apps/web/src/lib/scans.ts");
    const scoped = lib.slice(
      lib.indexOf("export async function deleteScan"),
      lib.indexOf("export async function deleteAllFindings")
    );
    expect(scoped).toContain("data.scans.deleteOne(input.scanId, input.ownerId)");
    expect(scoped).toContain('res.reason === "running"');

    // Ownership and the live-run guard live inside the mutation, so a scan
    // that started between a read and the delete is never removed mid-run.
    const fn = await src("../convex/functions/scans.ts");
    const mutation = fn.slice(fn.indexOf("export const deleteOne"));
    expect(mutation).toContain("row.ownerId !== ownerId");
    expect(mutation).toContain('row.status === "queued" || row.status === "running"');
    expect(mutation).toContain('reason: "running"');
  });

  it("relies on the scan mutation cascading findings and events", async () => {
    // Convex has no ON DELETE CASCADE: deleteChildren is the cascade, and it
    // must sweep both tables plus the stored slice objects.
    const fn = await src("../convex/functions/scans.ts");
    const sweep = fn.slice(
      fn.indexOf("async function deleteChildren"),
      fn.indexOf("export const deleteOne")
    );
    for (const table of ["findings", "scan_events", "scan_chunks"]) {
      expect(sweep, `deleteChildren must sweep ${table}`).toContain(`"${table}"`);
    }
    expect(sweep).toContain('ctx.storage.delete(chunk.storageId)');
  });

  it("offers the control only for finished scans, and only when signed in", async () => {
    const list = await src("../apps/web/src/components/ApplicationsList.tsx");
    expect(list).toMatch(/props\.canDelete\s*&&\s*\(s\.status === "done" \|\| s\.status === "failed"\)/);
    const dashboard = await src("../apps/web/src/app/dashboard/DashboardView.tsx");
    expect(dashboard).toContain("canDelete={props.canDelete ?? false}");
  });
});
