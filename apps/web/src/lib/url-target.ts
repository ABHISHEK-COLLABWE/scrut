import type { IncomingMessage } from "node:http";
import { lookup } from "node:dns/promises";
import { isBlockedHostname, isPrivateIp } from "@vibesec/core";
import { UserSafeError } from "./failure.js";

/**
 * Remote-target scans: the user pastes a URL and the AI tries to break in.
 *
 * ⚠️ THREAT MODEL — probing a user-supplied URL is a request-forgery feature
 * by design, so the endpoint is pinned to public internet hosts:
 * validateTargetUrl() rejects non-http(s) schemes and any literal/private
 * hostname (localhost, 10/8, 192.168/16, .local, .internal, bare IPs), and
 * assertPublicTarget() resolves the name and refuses private answers — the
 * DNS-rebinding corner a lexical check cannot see.
 *
 * Resolution happens before every request and again on every redirect hop, but
 * the fetch that follows resolves independently, so a name whose answer flips
 * between the two calls (a short-TTL rebind) is not strictly pinned. Closing
 * that last window needs a custom dispatcher; it is not worth one here.
 */

export type HostResolver = (host: string) => Promise<Array<{ address: string }>>;

const resolveAll: HostResolver = (host) => lookup(host, { all: true, verbatim: true });

/** True when the hostname points at infrastructure we must never probe. */
export function isPrivateHostname(host: string): boolean {
  return isBlockedHostname(host);
}

export function validateTargetUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UserSafeError("That is not a valid URL.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new UserSafeError("Only http(s) URLs can be scanned.");
  }
  if (isPrivateHostname(url.hostname)) {
    throw new UserSafeError("Only public internet URLs can be scanned — internal and local addresses are blocked.");
  }
  // The URL is persisted verbatim as the scan's display name and replayed into
  // the transcript, so anything in the userinfo slot would be stored in clear
  // text. A scan never needs it — refuse instead of holding a secret.
  if (url.username || url.password) {
    throw new UserSafeError(
      "Remove the login details from that URL — scan targets cannot include a username or password."
    );
  }
  return url;
}

const BLOCKED_MESSAGE =
  "Only public internet URLs can be scanned — internal and local addresses are blocked.";

/**
 * Resolve a validated host and refuse it if any answer is non-public.
 *
 * `isBlockedHostname` is lexical and cannot see `169.254.169.254.nip.io`; this
 * is the check that does. Every answer is inspected, not just the first: a
 * resolver that returns a public address alongside a private one cannot be
 * trusted to hand the second to the socket.
 */
export async function assertPublicHost(
  host: string,
  resolve: HostResolver = resolveAll
): Promise<void> {
  if (isBlockedHostname(host)) throw new UserSafeError(BLOCKED_MESSAGE);
  let answers: Array<{ address: string }>;
  try {
    answers = await resolve(host);
  } catch {
    throw new UserSafeError("That host could not be resolved.");
  }
  if (answers.length === 0 || answers.some((a) => isPrivateIp(a.address))) {
    throw new UserSafeError(BLOCKED_MESSAGE);
  }
}

/** Scheme + literal-host check, then a DNS answer check. */
export async function assertPublicTarget(url: URL, resolve: HostResolver = resolveAll): Promise<URL> {
  const target = validateTargetUrl(url.toString());
  await assertPublicHost(target.hostname, resolve);
  return target;
}

/**
 * Cheap liveness check on the public target before spending scan budget.
 * Returns true when the host answers with any HTTP status.
 *
 * Redirects are followed by hand, not by fetch: `redirect: "follow"` would
 * send the request to whatever the Location header names, which is how a
 * public URL turns into an SSRF pivot at a private address. Every hop is
 * re-validated, resolved and checked, and the body is drained under a byte cap
 * — a target that streams gigabytes must not take the function's heap with it.
 */
const MAX_REDIRECTS = 3;
const MAX_PROBE_BYTES = 256 * 1024;

export async function probePublicTarget(
  url: URL,
  timeoutMs = 8000,
  resolve: HostResolver = resolveAll
): Promise<boolean> {
  const deadline = AbortSignal.timeout(timeoutMs);
  let current = url;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    try {
      await assertPublicTarget(current, resolve);
    } catch {
      return false;
    }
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
        current = new URL(location, current);
      } catch {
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
