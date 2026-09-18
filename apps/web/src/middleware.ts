import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const isProd = process.env.NODE_ENV === "production";

const VISITOR_COOKIE = "lg_visitor";
const VISITOR_MAX_AGE = 60 * 60 * 24 * 365;

/**
 * Content-Security-Policy.
 *
 * Dev needs 'unsafe-eval' (Next's HMR/React refresh) and 'unsafe-inline';
 * production keeps 'unsafe-inline' for styles + Next's inline bootstrap but
 * drops 'unsafe-eval'. There is no third-party script, iframe, or remote
 * font in the app, so everything else locks down to 'self'.
 */
function csp(): string {
  const scriptSrc = isProd
    ? "script-src 'self' 'unsafe-inline'"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval'";

  return [
    "default-src 'self'",
    scriptSrc,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "media-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(isProd ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}

export function middleware(req: NextRequest) {
  // Anonymous identity: there is no sign-in, but a scan report contains the
  // user's file paths and secrets, so reads are scoped to the browser that
  // started the scan. Mint the id here (the only place that may set cookies
  // before a page renders) and mirror it onto the current request so the first
  // render already sees it instead of treating the visitor as brand new.
  const existing = req.cookies.get(VISITOR_COOKIE)?.value;
  const needsVisitor = !existing || existing.length < 16;
  const visitorId = needsVisitor ? crypto.randomUUID() : existing;

  const requestHeaders = new Headers(req.headers);
  if (needsVisitor) {
    const jar = req.cookies
      .getAll()
      .filter((c) => c.name !== VISITOR_COOKIE)
      .map((c) => `${c.name}=${c.value}`)
      .join("; ");
    requestHeaders.set("cookie", jar ? `${jar}; ${VISITOR_COOKIE}=${visitorId}` : `${VISITOR_COOKIE}=${visitorId}`);
  }

  const res = NextResponse.next({ request: { headers: requestHeaders } });

  if (needsVisitor) {
    res.cookies.set(VISITOR_COOKIE, visitorId, {
      httpOnly: true,
      sameSite: "lax",
      secure: isProd,
      path: "/",
      maxAge: VISITOR_MAX_AGE,
    });
  }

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

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
