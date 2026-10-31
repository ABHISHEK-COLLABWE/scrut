import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * The backend contract the product spec fixes. These assertions pin the Convex
 * schema itself — the single definition the deployment enforces — so a field
 * or index cannot quietly disappear from the shape every route and pipeline
 * write depends on.
 */

const schema = readFileSync(new URL("../convex/schema.ts", import.meta.url), "utf8");
const auth = readFileSync(new URL("../apps/web/src/lib/auth.ts", import.meta.url), "utf8");

/** Collapse runs of whitespace so assertions survive re-alignment. */
const flat = (s: string) => s.replace(/\s+/g, " ");

function tableBody(name: string): string {
  const m = schema.match(new RegExp(`${name}: defineTable\\(\\{([\\s\\S]*?)\\n  \\}\\)`));
  if (!m) throw new Error(`table ${name} not found in convex/schema.ts`);
  return m[1];
}

describe("convex schema: workspaces", () => {
  const ws = flat(tableBody("workspaces"));

  it("carries the spec'd columns", () => {
    expect(ws).toContain("id: v.string()");
    expect(ws).toContain("title: v.string()");
    expect(ws).toContain("userId: v.string()");
    // "message if needed" — optional payloads, not required writes.
    expect(ws).toContain("message: v.optional(v.record(v.string(), v.any()))");
    expect(ws).toContain("fileData: v.optional(v.record(v.string(), v.any()))");
    expect(ws).toContain("createdAt: v.number()");
    expect(ws).toContain("updatedAt: v.number()");
  });

  it("scopes ownership through the User mirror", () => {
    // Same join seam as scans.ownerId (users.clerkId), so access checks stay
    // one index read away.
    expect(schema).toContain('.index("by_user", ["userId"])');
  });
});

describe("convex schema: scan_chunks", () => {
  const chunk = flat(tableBody("scan_chunks"));

  it("keeps the slice bytes in storage, not the document", () => {
    // A document field caps at ~1 MiB while the transport slices at 3.5 MiB,
    // so the payload is a storage object and the row is bookkeeping only.
    expect(chunk).toContain('storageId: v.id("_storage")');
    expect(chunk).toContain("size: v.number()");
    expect(chunk).toContain("seq: v.number()");
    expect(chunk).not.toContain("bytes: v");
  });

  it("is keyed by scan + position", () => {
    // (scanId, seq) is what turns a re-delivered chunk into a no-op and what
    // finalize reads in order; there is no database uniqueness in Convex, so
    // the index plus a lookup inside one mutation is the whole guard.
    expect(chunk).toContain("scanId: v.string()");
    expect(schema).toContain('.index("by_scan_seq", ["scanId", "seq"])');
  });
});

describe("convex schema: users", () => {
  const user = flat(tableBody("users"));

  it("adds the display name field", () => {
    expect(user).toContain("name: v.optional(v.string())");
  });

  it("still carries the billing state the spec did not remove", () => {
    // Dropping Dodo's state here would strand every Pro account.
    expect(user).toContain("plan: v.string()");
    expect(user).toContain("planStatus: v.string()");
    expect(user).toContain("planRenewsAt: v.optional(v.number())");
    expect(user).toContain("planEventAt: v.optional(v.number())");
    expect(user).toContain("dodoCustomerId: v.optional(v.string())");
    expect(user).toContain("clerkId: v.string()");
  });

  it("makes the lookup keys indexes", () => {
    // "Unique" lives in one serializable mutation (index read → .unique() →
    // conditional write); the indexes are what keep those reads cheap.
    expect(schema).toContain('.index("by_clerk", ["clerkId"])');
    expect(schema).toContain('.index("by_email", ["email"])');
    expect(schema).toContain('.index("by_dodo_customer", ["dodoCustomerId"])');
  });
});

describe("convex schema: scans and findings", () => {
  it("points the archive at storage instead of an inline column", () => {
    const scan = flat(tableBody("scans"));
    expect(scan).toContain('archiveStorageId: v.optional(v.id("_storage"))');
    expect(scan).not.toContain("archive: v.bytes");
  });

  it("keeps the ownership and id lookups indexed", () => {
    expect(schema).toContain('.index("by_owner_created", ["ownerId", "createdAt"])');
    expect(schema).toContain('.index("by_legacy_id", ["id"])');
  });

  it("carries the finding fields every report row renders", () => {
    const finding = flat(tableBody("findings"));
    for (const field of [
      "whatIsWrong",
      "whyItMatters",
      "howToFix",
      "attackType",
      "cwe",
      "confidence",
      "reasoning",
      "exploitPath",
      "remediation",
      "models",
      "corroboration",
      "disputed",
      "dedupeKey",
    ]) {
      expect(finding).toContain(field + ":");
    }
    expect(schema).toContain('.index("by_scan_dedupe", ["scanId", "dedupeKey"])');
  });
});

describe("auth mirror: ensureUser fills the name", () => {
  it("profiles Clerk's fullName into User.name", () => {
    // The mirror stays lazy — the row (and now its name) appears on the
    // signed-in user's next activity, not at login.
    expect(flat(auth)).toContain("name: user.fullName ??");
  });
});

describe("auth mirror: email adoption", () => {
  const usersFn = readFileSync(
    new URL("../convex/functions/users.ts", import.meta.url),
    "utf8"
  );
  const ensure = usersFn.slice(
    usersFn.indexOf("export const ensureUser"),
    usersFn.indexOf("export const claimCustomer")
  );

  it("only lets a verified address merge another account's history", () => {
    // An unverified address is a string the person typed. Adopting on it
    // would hand whoever claims the victim's address their scans and plan.
    expect(ensure).toContain("if (a.emailVerifiedAt !== undefined) {");
    const verifyAt = ensure.indexOf("a.emailVerifiedAt !== undefined");
    const adoptAt = ensure.indexOf('withIndex("by_email"');
    expect(adoptAt).toBeGreaterThan(verifyAt);
  });

  it("adopts only an unambiguous match", () => {
    // Two rows can share an address when an earlier unverified claim created
    // one; picking either would be guessing, and `.unique()` over two rows
    // throws — so the lookup collects and requires exactly one.
    expect(ensure).toContain("byEmail.length === 1");
    const emailLookup = ensure.slice(
      ensure.indexOf('withIndex("by_email"'),
      ensure.indexOf("byEmail.length === 1")
    );
    expect(emailLookup).toContain(".collect()");
    expect(emailLookup).not.toContain(".unique()");
  });
});
