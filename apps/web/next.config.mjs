/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Don't tell the world which framework/version we run (matches our own
  // "server version exposed" finding in the sample report).
  poweredByHeader: false,
  // The floating dev-tools badge sits in the corner of every page and shows up
  // in screenshots. It has no business being visible in a product preview.
  devIndicators: false,
  experimental: {
    serverActions: { bodySizeLimit: "25mb" },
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
