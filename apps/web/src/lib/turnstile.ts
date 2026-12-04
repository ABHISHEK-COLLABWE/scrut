/**
 * Cloudflare Turnstile — optional bot verification for the app's public writes.
 *
 * Turnstile is the Cloudflare product that can be integrated into an app on a
 * `*.vercel.app` hostname. Cloudflare WAF is different: it is an edge/proxy
 * control that only works for a zone (custom domain) the account owns. This
 * module therefore covers the part that is actually installable in this repo.
 *
 * The feature is opt-in. When both keys are present the widget issues a
 * single-use token and the server verifies it with Siteverify before the write;
 * when they are absent the guard is skipped and /api/protection reports it as
 * disabled. The server never trusts the client's token alone, and it validates
 * the returned action and hostname as well as `success`.
 *
 * Why the hostname allowlist is mandatory: a valid token from another site
 * proves a human solved *a* Turnstile widget, not that they solved this one.
 * Cloudflare's own reference requires the check for exactly that reason.
 */
import { clientIp } from "./rate-limit";

export type TurnstileAction = "waitlist";

export interface TurnstileStatus {
  enabled: boolean;
  action: TurnstileAction;
  hostnames: number;
}

export type TurnstileVerdict =
  | { ok: true; skipped: boolean }
  | { ok: false; status: 403 | 503; error: string };

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** The public sitekey is safe to ship; the secret must never reach the client. */
export function turnstileSiteKey(): string {
  return process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ?? "";
}

function turnstileSecret(): string {
  return process.env.TURNSTILE_SECRET_KEY?.trim() ?? "";
}

/** Hostnames the widget is allowed to run on, from TURNSTILE_HOSTNAMES. */
export function turnstileHostnames(): Set<string> {
  return new Set(
    (process.env.TURNSTILE_HOSTNAMES ?? "")
      .split(",")
      .map((host) => host.trim().toLowerCase())
      .filter(Boolean)
  );
}

export function turnstileEnabled(): boolean {
  return Boolean(turnstileSiteKey() && turnstileSecret());
}

export function turnstileStatus(): TurnstileStatus {
  return {
    enabled: turnstileEnabled(),
    action: "waitlist",
    hostnames: turnstileHostnames().size,
  };
}

interface SiteverifyBody {
  success?: boolean;
  hostname?: string;
  action?: string;
  "error-codes"?: string[];
}

/**
 * Verify one Turnstile token for one action.
 *
 * Failure policy:
 *  - disabled: allow (the rest of the endpoint's guards still run);
 *  - enabled but misconfigured (no hostname allowlist): 503, fail closed;
 *  - missing/invalid token: 403;
 *  - Siteverify unreachable or non-2xx: 503, fail closed.
 *
 * A 503 is deliberate for infrastructure failures: silently accepting the
 * write would turn a Cloudflare outage into an open door. The response text is
 * user-safe and never includes the token or the secret.
 */
export async function verifyTurnstile(
  req: Request,
  token: string | undefined,
  action: TurnstileAction
): Promise<TurnstileVerdict> {
  if (!turnstileEnabled()) return { ok: true, skipped: true };

  if (!token) {
    return { ok: false, status: 403, error: "Complete the verification and try again." };
  }

  const hostnames = turnstileHostnames();
  if (hostnames.size === 0) {
    // A keyed deployment with no allowlist cannot distinguish its own widget
    // from a valid token minted for another site. Refuse instead of pretending.
    console.error("[turnstile] TURNSTILE_HOSTNAMES is empty; refusing to verify");
    return { ok: false, status: 503, error: "Verification is unavailable. Try again shortly." };
  }

  const form = new URLSearchParams({
    secret: turnstileSecret(),
    response: token,
  });
  const ip = clientIp(req);
  if (ip !== "unknown") form.set("remoteip", ip);

  let res: Response;
  try {
    res = await fetch(SITEVERIFY, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form,
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    return { ok: false, status: 503, error: "Verification is unavailable. Try again shortly." };
  }

  if (!res.ok) {
    return { ok: false, status: 503, error: "Verification is unavailable. Try again shortly." };
  }

  const data = (await res.json().catch(() => null)) as SiteverifyBody | null;
  const hostname = data?.hostname?.toLowerCase() ?? "";
  if (
    data?.success !== true ||
    data?.action !== action ||
    !hostname ||
    !hostnames.has(hostname)
  ) {
    console.warn(
      `[turnstile] rejected ${action}: success=${String(data?.success)} action=${data?.action ?? "?"} host=${hostname || "?"} codes=${(data?.["error-codes"] ?? []).join(",") || "none"}`
    );
    return { ok: false, status: 403, error: "Verification failed. Try again." };
  }

  return { ok: true, skipped: false };
}
