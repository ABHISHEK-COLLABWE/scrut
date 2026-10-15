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
  },

  // The workspace packages ship TypeScript source (`main: ./src/index.ts`) and
  // use NodeNext-style `./foo.js` specifiers that point at `./foo.ts` files.
  // tsx resolves that natively in the worker, and tsc resolves it for
  // typechecking, but webpack does not — so a runtime import of @vibesec/core
  // failed to build until these two settings were added. (Type-only imports
  // are erased at build time, which is why this only surfaced once the app
  // imported a function rather than a type.)
  transpilePackages: ["@vibesec/core", "@vibesec/db", "@vibesec/analyst", "@vibesec/scanners"],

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
};

export default nextConfig;
