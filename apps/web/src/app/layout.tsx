import type { Metadata } from "next";
import localFont from "next/font/local";
import { Analytics } from "@vercel/analytics/next";
import "./globals.css";
import LazyGuideChat from "@/components/LazyGuideChat";
import { ClerkBoundary } from "@/components/ClerkAvailability";
import { OG_IMAGE, SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SITE_URL } from "@/lib/seo";

// The app's faces, SELF-HOSTED, not `next/font/google`: the Google loader
// fetches its catalogue at build time, so one flaky CDN response in CI fails
// the whole build with a cryptic null deref (seen here: the git pipeline's
// `next build` died while identical local uploads passed).
//
// One voice site-wide, taken from the landing hero: Instrument Sans carries
// display (headings, buttons, wordmarks) and Source Sans 3 is body/UI. Both
// are open variable subsets vendored into ./fonts; the hero CSS historically
// aliased them as "Reference Display"/"Reference Sans" because the proprietary
// originals are not licensed. They are registered here instead of there so
// every route — app pages, legal, dashboard, waitlist — resolves the same
// tokens. JetBrains Mono stays the label/number face.
const refDisplay = localFont({
  src: "./fonts/reference-display.woff2",
  weight: "400 700",
  variable: "--font-ref-display",
  display: "swap",
});

const refSans = localFont({
  src: "./fonts/reference-sans.woff2",
  weight: "100 900",
  variable: "--font-ref-sans",
  display: "swap",
});

// Mono labels appear on the landing too (kickers, proof strip, the pass stub),
// so this one stays preloaded.
const jetbrains = localFont({
  src: "./fonts/jetbrains-mono.woff2",
  weight: "100 800",
  variable: "--font-jetbrains",
  display: "swap",
});

// The closing footer's headline is the one editorial serif on the site: the
// alpine panorama under it wants a high-contrast display face, not the UI sans.
// Self-hosted like the rest, so the build never reaches for Google.
const instrumentSerif = localFont({
  src: "./fonts/instrument-serif.woff2",
  weight: "400",
  variable: "--font-serif",
  display: "swap",
  // The only serif on the site is the closing footer headline. Preloading it
  // competes with the hero's two fonts for a face no one sees above the fold.
  preload: false,
});

export const metadata: Metadata = {
  // Absolute origin for canonicals and OG images on every route; page-level
  // metadata only supplies the path.
  metadataBase: new URL(SITE_URL),
  // Pages already carry the "— Orpe" suffix, so the template is a pass-through.
  title: {
    default: SITE_TITLE,
    template: "%s",
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  authors: [{ name: SITE_NAME, url: SITE_URL }],
  creator: SITE_NAME,
  publisher: SITE_NAME,
  category: "technology",
  keywords: [
    "security scanner for AI-built apps",
    "vibe coding security",
    "AI code security review",
    "secret scanning",
    "static analysis",
    "dependency audit",
    "AI red team",
    "Next.js security scanner",
  ],
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon-monochrome.svg", type: "image/svg+xml" },
      { url: "/icon-512.png", type: "image/png", sizes: "512x512" },
    ],
    apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
  },
  // Search-engine ownership proof. DNS TXT verification (the preferred method)
  // needs no code; setting these env vars adds the HTML-tag alternative for
  // Google Search Console and Bing Webmaster Tools.
  verification: {
    google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION,
    other: process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION
      ? { "msvalidate.01": process.env.NEXT_PUBLIC_BING_SITE_VERIFICATION }
      : {},
  },
  // Private surfaces opt out per page; everything else is indexable, with the
  // long-snippet / large-image previews answer engines read from.
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: {
    type: "website",
    siteName: SITE_NAME,
    locale: "en_US",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    url: "/",
    images: [OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    images: [OG_IMAGE.url],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html suppressHydrationWarning
      lang="en"
      data-scroll-behavior="smooth"
      className={`${refDisplay.variable} ${refSans.variable} ${jetbrains.variable} ${instrumentSerif.variable}`}
    >
      <body>
        {/* Clerk is not a site-wide dependency. Its provider lives only on the
            routes that actually render account UI (sign-in, sign-up); the
            landing's account pill loads its own provider only when a session
            cookie exists, and the marketing/content pages, legal pages and scan
            surfaces render plain sign-in/sign-up links and never load
            clerk-js. That keeps ~357 KB of third-party auth JavaScript off the
            first paint for signed-out visitors. The boundary stays here as the
            net for a CDN blip — see ClerkAvailability. */}
        <ClerkBoundary>{children}</ClerkBoundary>
        {/* The app-guide chatbot is a floating leaf on every page: it helps
            people find their way before they sign up and never touches the
            scan engine. Mounted after the hero has settled (or on the first
            interaction) so its bundle and bot image never compete with the
            first paint. */}
        <LazyGuideChat />
        {/* Cookieless page-view analytics served first-party from /_vercel/*
            (same-origin, so the CSP connect-src 'self' already covers it). */}
        <Analytics />
      </body>
    </html>
  );
}
