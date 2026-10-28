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
    expect(scoped).toMatch(/ownerId:\s*input\.ownerId/);
    expect(scoped).toMatch(/status:\s*\{\s*in:\s*\["done",\s*"failed"\]\s*\}/);
    expect(scoped).toContain("scan.deleteMany");
    // A single-row delete by id would drop the ownership and status guards.
    expect(scoped).not.toContain(".scan.delete(");
  });

  it("relies on the schema cascading findings and events", async () => {
    const schema = await readFile(
      new URL("../packages/db/prisma/schema.prisma", import.meta.url),
      "utf8"
    );
    const finding = schema.slice(schema.indexOf("model Finding"), schema.indexOf("model ScanEvent"));
    const event = schema.slice(schema.indexOf("model ScanEvent"), schema.indexOf("model WaitlistEntry"));
    expect(finding).toMatch(/onDelete:\s*Cascade/);
    expect(event).toMatch(/onDelete:\s*Cascade/);
  });

  it("offers the control only for finished scans, and only when signed in", async () => {
    const list = await src("../apps/web/src/components/ApplicationsList.tsx");
    expect(list).toMatch(/props\.canDelete\s*&&\s*\(s\.status === "done" \|\| s\.status === "failed"\)/);
    const dashboard = await src("../apps/web/src/app/dashboard/DashboardView.tsx");
    expect(dashboard).toContain("canDelete={props.canDelete ?? false}");
  });
});
