import { createHash, randomBytes } from "node:crypto";

/**
 * CI token minting and bearer parsing.
 *
 * Format: `scrut_ci_` + 32 random bytes (base64url). The raw value is shown
 * once, at creation. Only its SHA-256 digest is stored; lookups are by digest,
 * so the database never holds a usable credential.
 */
const PREFIX = "scrut_ci_";

export function mintCiToken(): {
  token: string;
  hash: string;
  /** First characters, safe to show in a token list. */
  label: string;
} {
  const secret = randomBytes(32).toString("base64url");
  const token = `${PREFIX}${secret}`;
  return {
    token,
    hash: hashCiToken(token),
    label: `${PREFIX}${secret.slice(0, 6)}…`,
  };
}

export function hashCiToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/**
 * Pull a token out of `Authorization: Bearer …`. Returns null for anything
 * that is not the expected shape — no trimming of whitespace tricks, no query
 * parameter fallback (a token in a URL leaks through logs).
 */
export function bearerToken(req: Request): string | null {
  const header = req.headers.get("authorization");
  if (!header) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
  const token = match?.[1];
  if (!token) return null;
  if (!token.startsWith(PREFIX) || token.length < PREFIX.length + 16) return null;
  return token;
}
