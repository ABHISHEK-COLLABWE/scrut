import { NextResponse } from "next/server";
import { clerkMiddleware } from "@clerk/nextjs/server";

const isProd = process.env.NODE_ENV === "production";

/**
 * Content-Security-Policy.
 *
 * Deliberately still an allowlist, not a permissive default: this app renders
 * strings taken from the code it scans, so a permissive script-src is the one
 * thing it cannot afford.
 *
 * Clerk's origins are back in the allowlist — clerk-js and its UI run inside
 * iframes served from the app's FAPI domain (*.clerk.accounts.dev for test
 * keys, *.clerk.com for local keys, api.clerk.dev for the backend entries).
 * When a production instance is claimed with a custom Clerk domain, that
 * domain must be added to script-src, connect-src and frame-src too.
 *
 * Payments stay outside this document: the upgrade action redirects to Dodo
 * Payments' hosted checkout, so the card form, its scripts and its frames are
 * Dodo's origin — nothing to allow here. Clerk's abuse-protection
 * (protect.clerk.com, including nonstandard ports) and telemetry hosts are
 * part of its documented CSP too.
 *
 * Dev needs 'unsafe-eval' (Next's HMR/React refresh) and 'unsafe-inline';
 * production keeps 'unsafe-inline' for styles + Next's inline bootstrap but
 * drops 'unsafe-eval'.
 */
const CLERK_SRC = "https://*.clerk.accounts.dev https://*.clerk.com https://api.clerk.dev https://api.clerk.com";

const CLERK_PROTECT = "https://*.protect.clerk.com https://challenges.cloudflare.com";
const CLERK_TELEMETRY = "https://clerk-telemetry.com https://*.clerk-telemetry.com";

function csp(): string {
  const scriptSrc = isProd
    ? `script-src 'self' 'unsafe-inline' ${CLERK_SRC} ${CLERK_PROTECT}`
    : `script-src 'self' 'unsafe-inline' 'unsafe-eval' ${CLERK_SRC} ${CLERK_PROTECT}`;

  // OAuth avatars arrive on the user button straight from the identity
  // provider; img.clerk.com mirrors uploads.
  const imgSrc = `img-src 'self' data: blob: ${CLERK_SRC} https://img.clerk.com https://lh3.googleusercontent.com`;

  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    imgSrc,
    "font-src 'self' data:",
    `connect-src 'self' ${CLERK_SRC} ${CLERK_TELEMETRY} https://*.protect.clerk.com:*`,
    `frame-src 'self' ${CLERK_SRC} ${CLERK_PROTECT}`,
    "worker-src 'self' blob:",
    "media-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isProd ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}

function securityHeaders(res: NextResponse): NextResponse {
  // Clickjacking + MIME sniffing + referrer + feature policy
  res.headers.set("X-Frame-Options", "DENY");
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
  res.headers.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), interest-cohort=()"
  );
  res.headers.set("X-DNS-Prefetch-Control", "off");

  // The uploaded-code scanner means an XSS bug would be handed attacker-
  // controlled text; CSP is the backstop that keeps it from becoming a
  // session hijack.
  res.headers.set("Content-Security-Policy", csp());

  // HSTS only over real HTTPS — browsers ignore it on http://localhost anyway.
  if (isProd) {
    res.headers.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains; preload");
  }

  // Belt-and-braces with poweredByHeader:false in next.config.mjs
  res.headers.delete("x-powered-by");
  return res;
}

/**
 * Header middleware plus Clerk's request-context plumbing. Pages and the
 * expensive handlers are protected individually where they run (the dashboard
 * page and `POST /api/scans` call `auth.protect()`; every ownership decision
 * reads `getOwnerId()`, which fails closed).
 */
export default clerkMiddleware((_, req) => securityHeaders(NextResponse.next()));

export const config = {
  matcher: [
    // Everything except Next's static output and the favicon.
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};
