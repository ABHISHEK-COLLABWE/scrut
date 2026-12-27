import type { Metadata } from "next";
import "./landing-v2/landing-v2.css";
import JsonLd from "@/components/JsonLd";
import LandingBody from "@/components/landing/LandingBody";
import LandingHero from "@/components/landing/LandingHero";
import { FAQ_ITEMS } from "@/lib/faq";
import {
  SITE_DESCRIPTION,
  SITE_TITLE,
  faqPageNode,
  founderNode,
  graph,
  organizationNode,
  pageMetadata,
  softwareApplicationNode,
  webPageNode,
  websiteNode,
} from "@/lib/seo";

/**
 * The landing. Promoted from the /landing-v2 experiment: the cinematic hero
 * fills exactly one viewport over the reference film, then the shipped
 * sections follow underneath, reused verbatim from LandingBody.
 *
 * Scoped entirely under `.landing` (tokens) / `lf-` (signatures) for the
 * sections, and `.veproc2` for the hero, so the app pages keep their own
 * light scope untouched.
 *
 * Motion: this script runs before first paint, adds `motion-pending` to <html>
 * so every entrance start state is hidden, and starts the 3500ms fallback
 * removal timer. The demo card's animationend (the last actor in the timeline)
 * retires it early — see LandingHero.
 */
const MOTION_BOOTSTRAP = `try{(function(){if(window.matchMedia("(prefers-reduced-motion: reduce)").matches)return;var d=document.documentElement;d.classList.add("motion-pending");window.__veprocMotionFallback=setTimeout(function(){d.classList.remove("motion-pending")},3500)})()}catch(e){}`;

// Runs before the hero parses. A Clerk session cookie means the header should
// show the account pill, not Sign Up; the hint hides the Sign Up label on the
// very first paint while the account island chunk loads. HeroClerkAccount
// removes the attribute if Clerk then resolves signed-out or never arrives.
const SESSION_BOOTSTRAP = `try{(function(){var c=document.cookie||"";var m=c.match(/(?:^|;\\s*)__client_uat=([^;]*)/);if((m&&m[1]!=="0")||/(?:^|;\\s*)__session=[^;]/.test(c)){document.documentElement.setAttribute("data-clerk-session","1")}})()}catch(e){}`;

export const metadata: Metadata = pageMetadata({
  path: "/",
  title: SITE_TITLE,
  description: SITE_DESCRIPTION,
});

// One entity graph for the whole product: Organization, site, application,
// this page, and the FAQ in the words the accordion actually renders.
const HOME_GRAPH = graph(
  organizationNode(),
  founderNode(),
  websiteNode(),
  softwareApplicationNode(),
  webPageNode({
    path: "/",
    name: SITE_TITLE,
    description: SITE_DESCRIPTION,
    aboutApplication: true,
  }),
  faqPageNode(FAQ_ITEMS)
);

export default function Landing() {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: MOTION_BOOTSTRAP }} />
      <script dangerouslySetInnerHTML={{ __html: SESSION_BOOTSTRAP }} />
      {/* `.landing` carries the tokens the reused sections below need; the
          hero scopes itself under .veproc2 and is unaffected. `isolate` is
          what lets the column rules paint over the white ground and under the
          content instead of escaping to the root. */}
      <main className="landing relative isolate bg-white text-[#0A0A0A]">
        <JsonLd data={HOME_GRAPH} />
        <div className="lf-vert-lines" aria-hidden="true" />
        <LandingHero />
        {/* The console section carries the tilted stage because the hero is
            cinematic rather than a product console. */}
        <LandingBody tiltedConsole />
      </main>
    </>
  );
}
