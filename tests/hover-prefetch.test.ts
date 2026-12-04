import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/**
 * Hover-intent prefetch: desktop-only speculative fetching that starts a
 * report's server render while the pointer rests on a scan row, before the
 * click. The gate (lib/speculate.ts) is tested as real units; the wiring is
 * asserted against the source, the repo's usual style.
 */
import { speculateAllowed, HOVER_DWELL_MS } from "../apps/web/src/lib/speculate";

/** A Chromium-shaped environment that says "desktop mouse, fast network". */
const desktop = (extra: Record<string, unknown> = {}) => ({
  matchMedia: () => ({ matches: true }),
  connection: { saveData: false, effectiveType: "4g" },
  ...extra,
});

describe("speculate gate", () => {
  it("needs a browser — SSR and tests forfeit speculation", () => {
    expect(speculateAllowed(undefined)).toBe(false);
    expect(speculateAllowed(null)).toBe(false);
    expect(speculateAllowed({ connection: { saveData: false } })).toBe(false);
  });

  it("refuses touch-primary devices (the mobile design stays untouched)", () => {
    // Phones report (hover: none)/(pointer: coarse): no speculation at all,
    // regardless of connection quality.
    expect(
      speculateAllowed({ matchMedia: () => ({ matches: false }) })
    ).toBe(false);
  });

  it("accepts a desktop pointer", () => {
    expect(speculateAllowed(desktop())).toBe(true);
  });

  it("respects the browser's own pessimism: Save-Data and slow links", () => {
    expect(speculateAllowed(desktop({ connection: { saveData: true, effectiveType: "4g" } }))).toBe(false);
    expect(speculateAllowed(desktop({ connection: { saveData: false, effectiveType: "2g" } }))).toBe(false);
    expect(speculateAllowed(desktop({ connection: { saveData: false, effectiveType: "slow-2g" } }))).toBe(false);
    expect(speculateAllowed(desktop({ connection: { saveData: false, effectiveType: "3g" } }))).toBe(true);
  });

  it("keeps a dwell window with room to feel, not to miss", () => {
    expect(HOVER_DWELL_MS).toBeGreaterThan(0);
    expect(HOVER_DWELL_MS).toBeLessThan(300);
  });
});

describe("hover-prefetch wiring", () => {
  const list = readFileSync(
    new URL("../apps/web/src/components/ApplicationsList.tsx", import.meta.url),
    "utf8"
  );
  const component = readFileSync(
    new URL("../apps/web/src/components/HoverPrefetchLink.tsx", import.meta.url),
    "utf8"
  );
  const uploader = readFileSync(
    new URL("../apps/web/src/components/DashboardUploader.tsx", import.meta.url),
    "utf8"
  );
  const landing = readFileSync(
    new URL("../apps/web/src/app/page.tsx", import.meta.url),
    "utf8"
  );
  // The hero lives in its own component since the landing merge — the CTAs
  // it renders moved with it, so the intent-prefetch contract is pinned
  // there, and page.tsx is only checked for delegating to that hero.
  const hero = readFileSync(
    new URL("../apps/web/src/components/landing/LandingHero.tsx", import.meta.url),
    "utf8"
  );
  const header = readFileSync(
    new URL("../apps/web/src/components/SiteHeader.tsx", import.meta.url),
    "utf8"
  );
  const config = readFileSync(
    new URL("../apps/web/next.config.mjs", import.meta.url),
    "utf8"
  );

  it("scan rows prefetch their report through HoverPrefetchLink", () => {
    expect(list).toContain(`import HoverPrefetchLink from "./HoverPrefetchLink"`);
    expect(list).toContain(`<HoverPrefetchLink href={\`/scan/\${s.id}\`}`);
    expect(list).not.toMatch(/<Link /);
  });

  it("the component gates through speculateAllowed and dwells before firing", () => {
    expect(component).toContain("speculateAllowed");
    expect(component).toContain("HOVER_DWELL_MS");
    // Leaving early cancels; keyboard use arms instantly.
    expect(component).toContain("onPointerEnter={speculate}");
    expect(component).toContain("onPointerLeave={disarm}");
    expect(component).toContain("onFocus={speculate}");
  });

  it("never speculates around a side-effecting boundary", () => {
    // DashboardUploader POSTs the scan (tokens, AI spend, a new row): there is
    // nothing read-only behind its hover to warm, and speculating a POST would
    // invent subscriptions. Keep the POST path prefetch-free.
    expect(uploader).not.toContain("router.prefetch");
  });

  it("the hero CTAs prefetch their destination on intent", () => {
    // The landing renders the hero component; the CTAs themselves live in
    // the hero since the merge.
    expect(landing).toContain(`import LandingHero from "@/components/landing/LandingHero"`);
    // The filled CTA lands on the dynamic dashboard render; the secondary
    // CTA opens a full demo report. Both are read-only, so both are safe to
    // speculate.
    expect(hero).toContain(`import HoverPrefetchLink from "@/components/HoverPrefetchLink"`);
    // /dashboard is auth-gated: an in-viewport prefetch only buys a redirect
    // to Clerk for signed-out visitors. The hero opts out of Next's viewport
    // prefetch and keeps HoverPrefetchLink's hover-intent speculation.
    expect(hero).toContain(
      `<HoverPrefetchLink href="/dashboard" prefetch={false} className="primary-cta">`,
    );
    expect(hero).toContain(`<HoverPrefetchLink href="/scan/demo" className="secondary-cta">`);
  });

  it("header route links prefetch, in-page anchors keep the plain Link", () => {
    expect(header).toContain(`import HoverPrefetchLink from "./HoverPrefetchLink"`);
    expect(header).toContain(`item.href.startsWith("/")`);
    expect(header).toContain("<HoverPrefetchLink");
  });

  it("staleTimes keeps the prefetched dynamic payload alive", () => {
    expect(config).toContain("staleTimes");
    expect(config).toContain("dynamic: 30");
  });
});
