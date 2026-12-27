import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { config as loadEnv } from "dotenv";

// Next loads env files from the app directory only, so the monorepo's shared
// .env — the one `npm run models:doctor` and the README both point at — was
// invisible to the server. The failure is silent by design: with no
// AI_API_KEY the analyst falls back to offline heuristics, the report
// still renders, and /api/health is the only thing that admits the red team,
// blue team and judge never ran.
//
// Load it here, before Next reads its own files. dotenv only fills variables
// that are not already set, so a real process variable wins, an app-local
// .env.local wins for anything it defines (Clerk keys stay local), and the
// root file supplies the rest. Safe to do at build time too: only NEXT_PUBLIC_*
// variables are inlined into the client bundle, and none live in the root file.
const appDir = dirname(fileURLToPath(import.meta.url));
loadEnv({ path: [join(appDir, ".env.local"), join(appDir, "../../.env")], quiet: true });

/** @type {import('next').NextConfig} */
// Align the body-parser hard ceiling with MAX_UPLOAD_MB — the route
// handler's own size guard only fires once the body parses, so a 25 MB
// bodySizeLimit silently killed uploads the app claims to accept (e.g.
// 111 MB on local dev where effectiveUploadMb defaults to 500). On Vercel
// the platform's own ~4.5 MB body cap is the real bottleneck; here we just
// match our own MAX_UPLOAD_MB so the route handler's 413 can fire instead
// of dying in req.formData().
const uploadLimitMb =
  Number.isFinite(Number(process.env.MAX_UPLOAD_MB)) &&
  Number(process.env.MAX_UPLOAD_MB) > 0
    ? Number(process.env.MAX_UPLOAD_MB)
    : 500;

const nextConfig = {
  reactStrictMode: true,
  // Don't tell the world which framework/version we run (matches our own
  // "server version exposed" finding in the sample report).
  poweredByHeader: false,
  // The floating dev-tools badge sits in the corner of every page and shows up
  // in screenshots. It has no business being visible in a product preview.
  devIndicators: false,
  experimental: {
    serverActions: { bodySizeLimit: `${uploadLimitMb}mb` },
    // When middleware matches a route (ours matches everything but static
    // assets), Next clones and buffers the request body so middleware and the
    // handler can both read it — capped at 10 MB by default. A zip over that
    // cap reached /api/scans truncated, died in req.formData(), and answered
    // "Try a smaller .zip file" even though the app advertises MAX_UPLOAD_MB.
    // Align this ceiling with the others so the route's own 413 fires instead.
    middlewareClientMaxBodySize: `${uploadLimitMb}mb`,
    // The hover-intent prefetch (components/HoverPrefetchLink.tsx) renders a
    // scan report's RSC payload before the click — but only staleTimes decides
    // whether the client router cache keeps it. The default for dynamic
    // payloads is 0: the prefetch would land and be discarded, and the click
    // would re-render from zero. Hold dynamic payloads for 30s (a report shell
    // is fine to be seconds old — its live board re-polls actual status
    // client-side); static stays at the framework default of 180.
    staleTimes: { dynamic: 30, static: 180 },
  },

  // The workspace packages ship TypeScript source (`main: ./src/index.ts`) and
  // use NodeNext-style `./foo.js` specifiers that point at `./foo.ts` files.
  // tsx resolves that natively in the worker, and tsc resolves it for
  // typechecking, but webpack does not — so a runtime import of @orpe/core
  // failed to build until these two settings were added. (Type-only imports
  // are erased at build time, which is why this only surfaced once the app
  // imported a function rather than a type.)
  transpilePackages: ["@orpe/core", "@orpe/db", "@orpe/analyst", "@orpe/scanners"],

  // The SAST scanner drives ESLint programmatically, and ESLint discovers its
  // own internals with dynamic requires that a bundler cannot follow. Keeping
  // these external means they are required from node_modules at runtime instead
  // of being traced into the function bundle, where they would break in ways
  // that only show up on a real scan. The scanner reports itself unavailable if
  // they are missing, so a mistake here degrades to "skipped", never a crash.
  serverExternalPackages: [
    "eslint",
    "eslint-plugin-security",
    "eslint-plugin-no-unsanitized",
    "@typescript-eslint/parser",
  ],
  webpack: (config) => {
    config.resolve.extensionAlias = {
      ...(config.resolve.extensionAlias ?? {}),
      ".js": [".ts", ".tsx", ".js"],
    };
    return config;
  },

  // Public media is replaced under a new URL, never edited in place: every
  // reference bumps `?v=`, so the browser can keep the bytes for a year
  // instead of revalidating the 1 MB hero clip on each visit. Only the
  // versioned files get this — og.jpg and the favicon are fetched by social
  // cards and crawlers that never see a `?v=`, and must stay revalidating.
  // Bump the `?v=` in the markup whenever one of these files changes.
  async headers() {
    const immutable = [
      { key: "Cache-Control", value: "public, max-age=31536000, immutable" },
    ];
    // Small UI art that is not versioned with `?v=`: let browsers keep it for
    // a week and revalidate in the background instead of a conditional
    // request on every page view.
    const staticAsset = [
      {
        key: "Cache-Control",
        value: "public, max-age=604800, stale-while-revalidate=86400",
      },
    ];
    return [
      { source: "/:all*(mp4|webm)", headers: immutable },
      { source: "/scan-demo-poster.jpg", headers: immutable },
      { source: "/hero-poster.webp", headers: immutable },
      { source: "/hero-poster-portrait.webp", headers: immutable },
      { source: "/hero-flower-poster.webp", headers: immutable },
      { source: "/footer-alpine-poster.webp", headers: immutable },
      { source: "/monitor-flat.webp", headers: immutable },
      { source: "/dashboard-live.webp", headers: immutable },
      { source: "/dashboard-live-1600.webp", headers: immutable },
      { source: "/dashboard-live.png", headers: immutable },
      { source: "/bot/:path*", headers: staticAsset },
      { source: "/logos/:path*", headers: staticAsset },
      { source: "/footer-sky-poster.jpg", headers: staticAsset },
    ];
  },
};

export default nextConfig;
