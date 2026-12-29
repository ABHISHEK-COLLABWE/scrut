import { NextResponse } from "next/server";
import { clerkMiddleware, createRouteMatcher } from "@clerk/nextjs/server";

const isProd = process.env.NODE_ENV === "production";

/**
 * The signed-in surface of the app, enforced before anything streams.
 *
 * The dashboard previously called `auth.protect()` inside the page component —
 * but its own `loading.tsx` (and the layout it wraps) flush a streaming shell
 * first, so an anonymous request got the skeleton as a 200 with the redirect
 * carried inline as a client-side directive: the shell was served to anyone
 * asking, bots never followed it at all. The guard belongs where no bytes have
 * streamed yet: here, where Clerk answers with a real redirect to the
 * `/sign-in` catch-all (?redirect_url= carries the intended destination, so the
 * sign-in drops the visitor right back where they clicked).
 *
 * Deliberately public: the landing and marketing pages, `/scan/demo` (the live
 * demo is the product's front door), the design previews (fixture data only),
 * the waitlist, and every API route — those handlers already fail closed with
 * 401s, and `POST /api/billing/webhook` must stay reachable for Dodo's
 * signed deliveries.
 */
const isProtectedRoute = createRouteMatcher([new RegExp("^/dashboard(?:/.*)?$")]);

/**
 * Content-Security-Policy.
 *
 * Deliberately still an allowlist, not a permissive default: this app renders
 * strings taken from the code it scans, so a permissive script-src is the one
 * thing it cannot afford.
 *
 * Clerk's origins are back in the allowlist — clerk-js and its UI run inside
 * iframes served from the app's FAPI domain (clerk.orpe.xyz for the production
 * instance, *.clerk.accounts.dev for test keys, *.clerk.com for local keys,
 * api.clerk.dev for the backend entries). A production instance claimed with a
 * custom Clerk domain must stay listed in script-src, connect-src and
 * frame-src too, or clerk-js is blocked and sign-in never paints.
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
const CLERK_SRC = "https://clerk.orpe.xyz https://*.clerk.accounts.dev https://*.clerk.com https://api.clerk.dev https://api.clerk.com";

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
    // Turnstile's explicit widget fetches its challenge configuration over
    // connect-src; the script and iframe origins are already in CLERK_PROTECT.
    `connect-src 'self' ${CLERK_SRC} ${CLERK_TELEMETRY} https://*.protect.clerk.com:* https://challenges.cloudflare.com`,
    `frame-src 'self' ${CLERK_SRC} ${CLERK_PROTECT}`,
    "worker-src 'self' blob:",
    // The landing hero experiment streams its full-bleed backdrop from a
    // single CloudFront bucket; this is the exact host, nothing broader.
    "media-src 'self' https://d8j0ntlcm91z4.cloudfront.net",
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
 * Lock session acceptance to the site's own origins once the live (production)
 * Clerk instance is wired. Without this, Clerk's default accepts requests from
 * any subdomain of orpe.xyz, so a compromised sibling subdomain could mint a
 * session for the app. Local dev and preview deployments keep the test key and
 * stay unrestricted so localhost and *.vercel.app sign-in still work.
 */
const LIVE_CLERK = (process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "").startsWith("pk_live_");
const CLERK_OPTIONS = LIVE_CLERK
  ? { authorizedParties: ["https://orpe.xyz", "https://www.orpe.xyz"] }
  : {};

/**
 * Header middleware plus Clerk's request-context plumbing. The gated pages
 * redirect at the edge (above); the expensive handlers are protected where
 * they run (every ownership decision reads `getOwnerId()`, which fails closed).
 */
export default clerkMiddleware(async (auth, req) => {
  if (isProtectedRoute(req)) {
    // Signed-out visitors get the Clerk catch-all sign-in, carrying the URL
    // they asked for; signed-in ones fall through to the headers below.
    await auth.protect();
  }
  return securityHeaders(NextResponse.next());
}, CLERK_OPTIONS);

export const config = {
  matcher: [
    // Everything except Next's static output and the favicon.
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};
