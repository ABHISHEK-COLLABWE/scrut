/**
 * Types for the two ESLint security plugins, which ship no declarations.
 *
 * Written locally on purpose. The alternative — relying on ambient types from a
 * hoisted dependency — is exactly how this project's first Vercel build failed:
 * `@types/yauzl` was declared only at the repo root, worked on a machine where
 * npm hoists, and broke on a clean install. Anything this package imports at
 * runtime declares its types here, so the build cannot depend on install layout.
 *
 * Only the surface actually used is described: the plugin object we hand to
 * ESLint's flat config. Nothing here invents API the plugins do not have.
 */
declare module "eslint-plugin-security" {
  const plugin: Record<string, unknown>;
  export default plugin;
}

declare module "eslint-plugin-no-unsanitized" {
  const plugin: Record<string, unknown>;
  export default plugin;
}
