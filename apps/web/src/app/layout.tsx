import type { Metadata } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import { JetBrains_Mono, Oxanium, Geist, Manrope, Inter } from "next/font/google";
import "./globals.css";
import { OG_IMAGE, SITE_DESCRIPTION, SITE_NAME, SITE_URL } from "@/lib/seo";

// The app's faces, read off the reference dashboard rather than guessed: Geist
// for UI and body, Oxanium for app display. Both are used only behind the app
// shell, so they are not preloaded — the marketing pages would otherwise pull
// them on every first visit for text they never render.
const geist = Geist({
  subsets: ["latin"],
  variable: "--font-geist",
  preload: false,
});

const oxanium = Oxanium({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-oxanium",
  preload: false,
});

// Mono labels appear on the landing too (kickers, proof strip, the pass stub),
// so this one stays preloaded.
const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-jetbrains",
});

// The AgenForce pair, landing only: Manrope carries the display voice
// (700–800, tight tracking — the geometric grotesque the template is set in)
// and Inter is the body face. Both land as CSS variables consumed by .landing.
const manrope = Manrope({
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  variable: "--font-manrope",
});

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
});

export const metadata: Metadata = {
  // Absolute origin for canonicals and OG images on every route; page-level
  // metadata only supplies the path.
  metadataBase: new URL(SITE_URL),
  // Pages already carry the "— Secura" suffix, so the template is a pass-through.
  title: {
    default: "Secura — security review for vibe-coded apps",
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
    title: "Secura — security review for vibe-coded apps",
    description: SITE_DESCRIPTION,
    url: "/",
    images: [OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: "Secura — security review for vibe-coded apps",
    description: SITE_DESCRIPTION,
    images: [OG_IMAGE.url],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className={`${oxanium.variable} ${jetbrains.variable} ${geist.variable} ${manrope.variable} ${inter.variable}`}
    >
      <body>
        {/* ClerkProvider sits inside <body>, not around <html>: the current
            SDK reads request data here safely, and it keeps the html element's
            font classes server-owned. */}
        <ClerkProvider>{children}</ClerkProvider>
      </body>
    </html>
  );
}
