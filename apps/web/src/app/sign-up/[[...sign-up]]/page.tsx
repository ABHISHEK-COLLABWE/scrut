import type { Metadata } from "next";
import { Suspense } from "react";
import { SignUp } from "@clerk/nextjs";
import BrandMark from "@/components/BrandMark";
import { ClerkReady } from "@/components/ClerkAvailability";

// Account creation is a flow, not a landing page.
export const metadata: Metadata = {
  title: "Create an account — Scrut",
  robots: { index: false, follow: false },
};

/**
 * The sign-up catch-all. Frames Clerk's card exactly like sign-in does —
 * white page, brand row, nothing else — and wraps the component in Suspense
 * the catch-all read-data rule asks for.
 */
export default function SignUpPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-8 px-6">
      <div className="flex items-center gap-2.5 text-[#0A0A0A]">
        <BrandMark size={20} />
        <span className="font-display text-[15px] font-semibold tracking-[0.18em]">SCRUT</span>
      </div>
      <ClerkReady>
        <Suspense>
          <SignUp fallbackRedirectUrl="/dashboard" />
        </Suspense>
      </ClerkReady>
    </div>
  );
}
