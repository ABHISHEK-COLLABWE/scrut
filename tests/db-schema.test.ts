import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * The database contract the product spec fixes: a per-account `Workspace`
 * table and a display `name` on the `User` mirror. These assertions pin the
 * schema file itself; applying it (Supabase) is `npm run db:push` +
 * `npm run db:harden` at deploy time. The hardening script's verification
 * list is pinned here too, so a future table cannot quietly skip its
 * RLS-enable line.
 */

const schema = readFileSync(
  new URL("../packages/db/prisma/schema.prisma", import.meta.url),
  "utf8"
);
const hardening = readFileSync(
  new URL("../packages/db/sql/supabase-hardening.sql", import.meta.url),
  "utf8"
);
const auth = readFileSync(
  new URL("../apps/web/src/lib/auth.ts", import.meta.url),
  "utf8"
);
const hardenScript = readFileSync(
  new URL("../scripts/harden-db.mjs", import.meta.url),
  "utf8"
);

/** Collapse runs of whitespace so assertions survive re-alignment. */
const flat = (s: string) => s.replace(/\s+/g, " ");

function modelBody(name: string): string {
  const m = schema.match(new RegExp(`model ${name} \\{([\\s\\S]*?)\\n\\}`));
  if (!m) throw new Error(`model ${name} not found in schema.prisma`);
  return m[1];
}

describe("db schema: Workspace", () => {
  const ws = flat(modelBody("Workspace"));

  it("carries the spec'd columns", () => {
    expect(ws).toContain("id String @id @default(cuid())");
    expect(ws).toContain("title String");
    expect(ws).toContain("userId String");
    // "message if needed" — optional payloads, not required writes.
    expect(ws).toContain("message Json?");
    expect(ws).toContain("fileData Json?");
    expect(ws).toContain("createdAt DateTime @default(now())");
    expect(ws).toContain("updatedAt DateTime @updatedAt");
  });

  it("scopes ownership through the User mirror, cascade on account deletion", () => {
    // The same join seam as Scan.ownerId (User.clerkId) so access checks stay
    // one `where` away — and a deleted account cannot leave its workspace
    // holding someone else's files.
    expect(ws).toContain(
      "user User @relation(fields: [userId], references: [clerkId], onDelete: Cascade)"
    );
    expect(ws).toContain("@@index([userId])");
  });

  it("has the relation's back side on User", () => {
    // Prisma refuses to generate a one-sided relation; both sides existing is
    // part of the contract.
    expect(flat(modelBody("User"))).toContain("workspaces Workspace[]");
  });
});

describe("db schema: ScanChunk", () => {
  const chunk = flat(modelBody("ScanChunk"));

  it("carries one slice of a chunked upload, keyed by scan + position", () => {
    // The row-per-slice shape that makes big uploads fast: one small INSERT
    // per chunk instead of concatenating the whole archive on every call.
    expect(chunk).toContain("id String @id @default(cuid())");
    expect(chunk).toContain("scanId String");
    expect(chunk).toContain("seq Int");
    expect(chunk).toContain("bytes Bytes");
    expect(chunk).toContain("createdAt DateTime @default(now())");
  });

  it("is cascade-deleted with its scan and unique per position", () => {
    // The scan row owns the slices: rejecting/deleting an upload must sweep
    // its half-transferred megabytes with it, and the (scanId, seq) pair is
    // what turns a re-delivered chunk into a no-op rather than corruption.
    expect(chunk).toContain(
      "scan Scan @relation(fields: [scanId], references: [id], onDelete: Cascade)"
    );
    expect(chunk).toContain("@@unique([scanId, seq])");
  });

  it("has the back side on Scan", () => {
    expect(flat(modelBody("Scan"))).toContain("chunks ScanChunk[]");
  });
});

describe("db schema: User", () => {
  const user = flat(modelBody("User"));

  it("adds the display name column", () => {
    expect(user).toContain("name String?");
  });

  it("still carries the billing columns the spec did not remove", () => {
    // The spec lists the profile subset; dropping Dodo's state here would
    // strand every Pro account's entitlement.
    expect(user).toContain('plan String @default("free")');
    expect(user).toContain("planStatus String");
    expect(user).toContain("planRenewsAt DateTime?");
    expect(user).toContain("dodoCustomerId String?");
    expect(user).toContain("clerkId String @unique");
  });
});

describe("db hardening: Workspace is not reachable through the Data API", () => {
  it("is RLS-enabled like every other table", () => {
    const tables = [
      "User",
      "Scan",
      "Finding",
      "ScanEvent",
      "WaitlistEntry",
      "Workspace",
      "ScanChunk",
    ];
    for (const t of tables) {
      expect(hardening).toContain(`alter table "${t}" enable row level security;`);
    }
    expect(flat(hardening)).toContain(
      "array['User', 'Scan', 'Finding', 'ScanEvent', 'WaitlistEntry', 'Workspace', 'ScanChunk']"
    );
  });

  it("is in the harden script's verification list", () => {
    // pg_class in-list (postgres literals, appended) + the expected list (JS
    // literals, alphabetized) — both must carry every table.
    expect(flat(hardenScript)).toContain("'WaitlistEntry', 'Workspace', 'ScanChunk')");
    expect(flat(hardenScript)).toContain('"Scan", "ScanChunk", "ScanEvent"');
  });
});

describe("auth mirror: ensureUser fills the name", () => {
  it("profiles Clerk's fullName into User.name", () => {
    // The mirror stays lazy — the row (and now its name) appears on the
    // signed-in user's next activity, not at login.
    expect(flat(auth)).toContain("name: user.fullName ??");
  });
});
