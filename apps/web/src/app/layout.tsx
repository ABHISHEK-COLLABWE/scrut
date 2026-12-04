import type { Metadata } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import localFont from "next/font/local";
import "./globals.css";
import GuideChat from "@/components/GuideChat";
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
});

export const metadata: Metadata = {
  // Absolute origin for canonicals and OG images on every route; page-level
  // metadata only supplies the path.
  metadataBase: new URL(SITE_URL),
  // Pages already carry the "— Scrut" suffix, so the template is a pass-through.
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
      className={`${refDisplay.variable} ${refSans.variable} ${jetbrains.variable} ${instrumentSerif.variable}`}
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
