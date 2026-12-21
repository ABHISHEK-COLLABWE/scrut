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

describe("convex schema: retired tables", () => {
  it("no longer carries workspaces — it had zero consumers", () => {
    expect(schema).not.toContain("workspaces: defineTable(");
  });

  it("keeps ownership on the scans/users pair, which is all that is read", () => {
    // The mirrors that matter today: every ownership decision is
    // scans.ownerId (users.clerkId) — one index read away.
    expect(schema).not.toContain(".index(\"by_user\", [\"userId\"])");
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

describe("billing ledger and entitlement holds", () => {
  const user = flat(tableBody("users"));
  const ledger = flat(tableBody("billing_webhook_events"));
  const usersFn = readFileSync(
    new URL("../convex/functions/users.ts", import.meta.url),
    "utf8"
  );
  const billingFn = readFileSync(
    new URL("../convex/functions/billing.ts", import.meta.url),
    "utf8"
  );

  it("stores account status and refund/dispute holds on the User row", () => {
    for (const field of [
      "accountStatus: v.optional(v.string())",
      "billingHold: v.optional(v.string())",
      "billingHoldSubscriptionId: v.optional(v.string())",
      "billingHoldAt: v.optional(v.number())",
      "billingHoldRef: v.optional(v.string())",
    ]) {
      expect(user).toContain(field);
    }
    expect(schema).toContain('.index("by_dodo_subscription", ["dodoSubscriptionId"])');
  });

  it("keeps a durable, indexed webhook ledger keyed by event id", () => {
    expect(ledger).toContain("eventId: v.string()");
    expect(ledger).toContain("outcome: v.string()");
    expect(schema).toContain('.index("by_event_id", ["eventId"])');
    expect(schema).toContain('.index("by_dispute_id", ["disputeId"])');
    expect(schema).toContain('.index("by_received", ["receivedAt"])');
  });

  it("dedupes applyPlan before any patch and records every outcome", () => {
    const apply = usersFn.slice(
      usersFn.indexOf("export const applyPlan"),
      usersFn.indexOf("export const setAccountStatus")
    );
    const dupAt = apply.indexOf('withIndex("by_event_id"');
    const patchAt = apply.indexOf("ctx.db.patch(row._id");
    expect(dupAt).toBeGreaterThan(-1);
    expect(dupAt).toBeLessThan(patchAt);
    expect(apply).toContain("if (seen) return \"duplicate\" as const;");
    // Subscription-id collision guard runs before the patch.
    const subGuardAt = apply.indexOf('withIndex("by_dodo_subscription"');
    expect(subGuardAt).toBeGreaterThan(-1);
    expect(subGuardAt).toBeLessThan(patchAt);
    expect(apply).toContain('return "conflict" as const;');
    // A timestamp-less snapshot must preserve the previous ordering watermark.
    expect(apply).toContain(
      "...(a.planEventAt !== undefined ? { planEventAt: a.planEventAt } : {})"
    );
  });

  it("rejects linking a Dodo customer already attached to another account", () => {
    const claim = usersFn.slice(
      usersFn.indexOf("export const claimCustomer"),
      usersFn.indexOf("export const clearCustomer")
    );
    expect(claim).toContain('withIndex("by_dodo_customer"');
    expect(claim).toContain("holder._id !== row._id");
    expect(claim).toContain("return { linked: null, conflict: true }");
  });

  it("dedupes holds transactionally, scopes releases and blocks stale dispute holds", () => {
    const hold = billingFn.slice(billingFn.indexOf("export const applyBillingHold"));
    expect(hold).toContain('withIndex("by_event_id"');
    expect(hold).toContain('if (seen) return "duplicate" as const;');
    expect(hold).toContain('withIndex("by_dispute_id"');
    expect(hold).toContain("e.outcome === \"hold_released\"");
    expect(hold).toContain('return "stale" as const;');
    expect(hold).toContain("row.billingHold === a.kind && row.billingHoldRef === a.holdRef");
    expect(hold).toContain("billingHoldSubscriptionId: a.subscriptionId ?? row.dodoSubscriptionId");
  });

  it("keeps the webhook ledger out of the publicly callable surface", () => {
    // Every Convex function is internalMutation/internalQuery — no public
    // mutation accepts a clerkId or writes plan state from the browser.
    const code = (src: string) =>
      src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    expect(code(billingFn)).not.toMatch(/\bmutation\s*\(/);
    expect(code(usersFn)).not.toMatch(/\bmutation\s*\(/);
    expect(code(billingFn)).toContain("internalMutation({");
    expect(code(usersFn)).toContain("internalMutation({");
  });
});
