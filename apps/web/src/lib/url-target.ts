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
 *
 * Redirects are followed by hand, not by fetch: `redirect: "follow"` would
 * send the request to whatever the Location header names, which is how a
 * public URL turns into an SSRF pivot at a private address. Every hop is
 * re-validated, and the body is drained under a byte cap — a target that
 * streams gigabytes must not take the function's heap with it.
 */
const MAX_REDIRECTS = 3;
const MAX_PROBE_BYTES = 256 * 1024;

export async function probePublicTarget(url: URL, timeoutMs = 8000): Promise<boolean> {
  const deadline = AbortSignal.timeout(timeoutMs);
  let current = url;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    let res: Response;
    try {
      res = await fetch(current, {
        method: "GET",
        redirect: "manual",
        signal: deadline,
        headers: { "user-agent": "secura-recon/0.1", accept: "*/*" },
      });
    } catch {
      return false;
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) return false;
      try {
        current = validateTargetUrl(new URL(location, current).toString());
      } catch {
        // Redirect into a private address or a non-http scheme: refuse.
        return false;
      }
      continue;
    }

    await drainCapped(res, MAX_PROBE_BYTES);
    return true;
  }
  return false;
}

/** Read at most `limit` bytes, then hang up. */
async function drainCapped(res: Response, limit: number): Promise<void> {
  if (!res.body) return;
  const reader = res.body.getReader();
  let seen = 0;
  try {
    while (seen < limit) {
      const { done, value } = await reader.read();
      if (done) return;
      seen += value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

/** Type re-export for callers that surface probe responses in the transcript. */
export type ProbeResponse = Pick<IncomingMessage, "statusCode">;
