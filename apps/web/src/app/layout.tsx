import type { Metadata } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import localFont from "next/font/local";
import "./globals.css";
import GuideChat from "@/components/GuideChat";
import { ClerkBoundary } from "@/components/ClerkAvailability";
import { OG_IMAGE, SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SITE_URL } from "@/lib/seo";

// The app's faces, read off the reference dashboard rather than guessed — and
// SELF-HOSTED, not `next/font/google`: the Google loader fetches its catalogue
// at build time, so one flaky CDN response in CI fails the whole build with a
// cryptic null deref (seen here: the git pipeline's `next build` died while
// identical local uploads passed). These are the latin variable subsets
// vendored from Fontsource; the CSS variable names are unchanged, so no other
// file moves. Geist is UI/body, Oxanium the app display face, JetBrains Mono
// labels the landing kickers, and the Manrope/Inter pair carries the landing's
// display + body voice.
const geist = localFont({
  src: "./fonts/geist.woff2",
  weight: "100 900",
  variable: "--font-geist",
  preload: false,
  display: "swap",
});

const oxanium = localFont({
  src: "./fonts/oxanium.woff2",
  weight: "200 800",
  variable: "--font-oxanium",
  preload: false,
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

// The AgenForce pair, landing only: Manrope carries the display voice
// (700–800, tight tracking — the geometric grotesque the template is set in)
// and Inter is the body face. Both land as CSS variables consumed by .landing.
const manrope = localFont({
  src: "./fonts/manrope.woff2",
  weight: "200 800",
  variable: "--font-manrope",
  display: "swap",
});

const inter = localFont({
  src: "./fonts/inter.woff2",
  weight: "100 900",
  variable: "--font-inter",
  display: "swap",
});

export const metadata: Metadata = {
  // Absolute origin for canonicals and OG images on every route; page-level
  // metadata only supplies the path.
  metadataBase: new URL(SITE_URL),
  // Pages already carry the "— Secura" suffix, so the template is a pass-through.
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
  icons: { icon: "/favicon-monochrome.svg" },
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
      className={`${oxanium.variable} ${jetbrains.variable} ${geist.variable} ${manrope.variable} ${inter.variable}`}
    >
      <body>
        {/* ClerkProvider sits inside <body>, not around <html>: the current
            SDK reads request data here safely, and it keeps the html element's
            font classes server-owned. The boundary below it is the net for a
            CDN blip — see ClerkAvailability. */}
        <ClerkBoundary>
          <ClerkProvider>{children}</ClerkProvider>
        </ClerkBoundary>
        {/* The app-guide chatbot is a floating leaf on every page: it helps
            people find their way before they sign up and never touches the
            scan engine. Hidden from screen-reader page flows as a dialog via
            its own aria plumbing inside the component. */}
        <GuideChat />
      </body>
    </html>
  );
}
