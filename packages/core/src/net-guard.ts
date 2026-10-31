/**
 * Address classification for the two places this app talks to a host somebody
 * else chose: a live URL scan's target and the analyst's probe loop.
 *
 * Pure string logic on purpose — no `node:net`, no DNS. The callers that can
 * resolve (the web route and the analyst) do that themselves and ask
 * `isPrivateIp` about every answer; keeping the predicate here is what stops
 * the two implementations from drifting apart the way they already had.
 *
 * Deny-by-default: anything that is not clearly a public unicast address is
 * treated as internal. False positives cost a user one scan; a false negative
 * points our HTTP client at the function's own network.
 */

const BLOCKED_SUFFIXES = [".local", ".internal", ".localdomain", ".home.arpa", ".lan"];

/** Dotted-quad parse; null when the string is not a v4 literal. */
function ipv4(address: string): number[] | null {
  const parts = address.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n > 255) return null;
    octets.push(n);
  }
  return octets;
}

function isPrivateV4(octets: number[]): boolean {
  const [a, b, c] = octets as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return true; // this-network, private, loopback
  if (a === 169 && b === 254) return true; // link-local (cloud metadata lives here)
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF protocol assignments, TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast, reserved, broadcast
  return false;
}

function isPrivateV6(address: string): boolean {
  const a = address.toLowerCase().split("%")[0] ?? "";
  if (a === "::" || a === "::1") return true;

  // Any transition form that carries a v4 address can smuggle one in.
  const embedded = a.match(/(\d{1,3}(?:\.\d{1,3}){3})$/);
  if (embedded) return true;
  if (a.startsWith("::ffff:") || a.startsWith("64:ff9b:") || a.startsWith("2002:")) return true;

  if (a.startsWith("100::")) return true; // discard-only
  if (/^f[cd]/.test(a)) return true; // unique local fc00::/7
  if (/^fe/.test(a)) return true; // link-local fe80::/10 + site-local fec0::/10
  return false;
}

/** True when the address is anything other than public unicast. */
export function isPrivateIp(address: string): boolean {
  const trimmed = address.trim().replace(/^\[|\]$/g, "");
  const v4 = ipv4(trimmed);
  if (v4) return isPrivateV4(v4);
  if (trimmed.includes(":")) return isPrivateV6(trimmed);
  // Not an address at all: treat as unsafe rather than guessing.
  return true;
}

/**
 * True when a *hostname* is itself off limits: a blocked name or suffix, or a
 * literal IP of any kind. Literal public IPs are refused too — a scan target
 * names a host, and accepting raw addresses only widens the bypass surface.
 */
export function isBlockedHostname(host: string): boolean {
  let h = host.trim().toLowerCase().replace(/\.$/, "");
  if (h.startsWith("[") && h.endsWith("]")) h = h.slice(1, -1);
  if (!h) return true;
  if (h === "localhost" || h.endsWith(".localhost")) return true;
  if (BLOCKED_SUFFIXES.some((suffix) => h.endsWith(suffix))) return true;
  if (h.includes(":")) return true; // bracketed or bare IPv6 literal
  if (ipv4(h)) return true;
  return false;
}
