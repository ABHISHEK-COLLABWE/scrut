import type { Metadata } from "next";
import "./landing-v2.css";
import LandingHero from "@/components/landing/LandingHero";
import LandingBody from "@/components/landing/LandingBody";

/**
 * Landing hero experiment — PREVIEW ROUTE (/landing-v2).
 *
 * What this is: the Vantage full-viewport hero in its original dark treatment —
 * the black cinematic video unfiltered, white type and dark-teal glass on top —
 * followed by the real landing's sections (security stack, product, pricing,
 * FAQ, footer) reused verbatim from LandingBody. Two CTAs: Start your free scan
 * and View a demo scan. Deliberately noindex: it is an experiment until the
 * user green-lights promoting it onto the real landing.
 *
 * Fonts: the hero's faces — Instrument Sans for the headline, Source Sans 3
 * for the copy — are open variable subsets vendored under src/app/fonts and
 * registered in the root layout as --font-ref-display / --font-ref-sans. The
 * rest of the site now resolves the same two faces.
 *
 * Motion: this script runs before first paint, adds `motion-pending` to <html>
 * so every entrance start state is hidden, and starts the 3500ms fallback
 * removal timer. The demo card's animationend (the last actor in the timeline)
 * retires it early — see LandingHero.
 */
const MOTION_BOOTSTRAP = `try{(function(){if(window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;var d=document.documentElement;d.classList.add("motion-pending");window.__veprocMotionFallback=setTimeout(function(){d.classList.remove("motion-pending")},3500)})()}catch(e){}`;

export const metadata: Metadata = {
  title: "Security review built for the way you vibe-code · RepoRadar",
  description:
    "Point RepoRadar at your repo and a panel of AI agents returns a prioritized security report with a fix for every finding.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function LandingV2Page() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: MOTION_BOOTSTRAP }} />
      {/* `.landing` carries the shipped tokens the reused sections below need;
          the hero scopes itself under .veproc2 and is unaffected. `isolate`
          is what lets the page-wide column rules paint over the white ground
          and under the content instead of escaping to the root. */}
      <main className="landing relative isolate bg-white text-[#0A0A0A]">
        <div className="lf-vert-lines" aria-hidden="true" />
        <LandingHero />
        {/* The console section carries the tilted stage here, because this
            page's hero is the flower instead of the dashboard. */}
        <LandingBody tiltedConsole />
      </main>
    </>
  );
}
