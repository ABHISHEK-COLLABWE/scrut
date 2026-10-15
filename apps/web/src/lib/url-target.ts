import type { IncomingMessage } from "node:http";
import { isIP } from "node:net";

/**
 * Remote-target scans: the user pastes a URL and the AI tries to break in.
 *
 * ⚠️ THREAT MODEL — probing a user-supplied URL is a request-forgery feature
 * by design, so the endpoint is pinned to public internet hosts:
 * validateTargetUrl() rejects non-http(s) schemes and any literal/private
 * hostname (localhost, 10/8, 192.168/16, .local, .internal, bare IPs).
 *
 * ponytail: the DNS-rebinding corner (public name resolving to a private IP)
 * is left to the agent's egress environment; if that matters, resolve the
 * hostname here and refuse private answers before any probe runs.
 */

const BLOCKED_NAMES = new Set(["localhost"]);
const BLOCKED_SUFFIXES = [".local", ".internal", ".localdomain"];

/** True when the hostname points at infrastructure we must never probe. */
export function isPrivateHostname(host: string): boolean {
  const h = host.toLowerCase().replace(/\.$/, "");
  if (BLOCKED_NAMES.has(h) || BLOCKED_SUFFIXES.some((s) => h.endsWith(s))) return true;
  // Literal IPs (v4 or v6) are always denied: internal addresses written raw.
  if (isIP(h) !== 0) return true;
  // v4-mapped / private v6 literals arrive as hostnames with colons.
  if (h.includes(":")) return true;
  return false;
}

export function validateTargetUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("That is not a valid URL.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("Only http(s) URLs can be scanned.");
  }
  if (isPrivateHostname(url.hostname)) {
    throw new Error("Only public internet URLs can be scanned — internal and local addresses are blocked.");
  }
  return url;
}

/**
 * Cheap liveness check on the public target before spending scan budget.
 * Returns true when the host answers with any HTTP status.
 */
export async function probePublicTarget(url: URL, timeoutMs = 8000): Promise<boolean> {
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "user-agent": "vibesec-recon/0.1", accept: "*/*" },
    });
    // Drain the body so the socket is released; status alone is all we need.
    await res.arrayBuffer();
    return true;
  } catch {
    return false;
  }
}

/** Type re-export for callers that surface probe responses in the transcript. */
export type ProbeResponse = Pick<IncomingMessage, "statusCode">;
