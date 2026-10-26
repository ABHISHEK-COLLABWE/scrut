import type { Metadata } from "next";
import { ClerkProvider } from "@clerk/nextjs";
import { Poppins, JetBrains_Mono, Oxanium, Syncopate, Geist, Outfit } from "next/font/google";
import "./globals.css";

const poppins = Poppins({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-poppins",
});

// The reference dashboard's faces, read off the live page rather than guessed:
// Geist for UI and body, Outfit for headings and display numbers. Scoped to the
// reference pages via .ref-scope, like the landing's .landing-pair.
const geist = Geist({
  subsets: ["latin"],
  variable: "--font-geist",
});

const outfit = Outfit({
  subsets: ["latin"],
  variable: "--font-outfit",
});

// The robotic pair, landing only: Oxanium carries the display voice (sci-fi
// squared skeleton, engineered terminals) and Syncopate — wide, all-caps,
// instrumentation-panel energy — is the brand wordmark face. Body stays Poppins.
const oxanium = Oxanium({
  subsets: ["latin"],
  weight: ["500", "600", "700"],
  variable: "--font-oxanium",
});

const syncopate = Syncopate({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-syncopate",
});

const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-jetbrains",
});

export const metadata: Metadata = {
  title: "Secura — security review for vibe-coded apps",
  description:
    "Upload your AI-built project. Deterministic scanners and an AI red team find what the code generator left open — with evidence and fixes.",
  icons: { icon: "/favicon-monochrome.svg" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      data-scroll-behavior="smooth"
      className={`${poppins.variable} ${oxanium.variable} ${syncopate.variable} ${jetbrains.variable} ${geist.variable} ${outfit.variable}`}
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
