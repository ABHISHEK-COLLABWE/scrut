import type { Metadata } from "next";
import { Suspense } from "react";
import { SignIn } from "@clerk/nextjs";
import BrandMark from "@/components/BrandMark";
import { ClerkReady } from "@/components/ClerkAvailability";

// Sign-in is a flow, not a landing page.
export const metadata: Metadata = {
  title: "Sign in — Scrut",
  robots: { index: false, follow: false },
};

/**
 * The sign-in catch-all. Clerk owns the markup inside the card; the page only
 * frames it — same white page, same brand row — so the flow reads as part of
 * the site without competing with the component's own layout.
 */
export default function SignInPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-8 px-6">
      <div className="flex items-center gap-2.5 text-[#0A0A0A]">
        <BrandMark size={20} />
        <span className="font-display text-[15px] font-semibold tracking-[0.18em]">SCRUT</span>
      </div>
      {/* Clerk owns the card; the watchdog is what it renders instead when
          Clerk's own bundle never arrives. */}
      <ClerkReady>
        <Suspense>
          <SignIn fallbackRedirectUrl="/dashboard" />
        </Suspense>
      </ClerkReady>
    </div>
  );
}
