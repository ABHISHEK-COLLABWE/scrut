"use client";

import { ClerkProvider, UserButton, useAuth } from "@clerk/nextjs";
import { useEffect, type ReactNode } from "react";
import { useClerkLost } from "@/components/ClerkAvailability";

/**
 * The hero's signed-in control: Clerk's avatar and account menu, inside the
 * same white pill the Sign Up button occupies when signed out.
 *
 * Loaded only on demand by LandingHero — never imported into the landing
 * bundle directly — so a signed-out visitor never pays for clerk-js. The
 * pre-paint session hint in page.tsx hides the Sign Up label while this chunk
 * loads for a signed-in visitor. If Clerk resolves signed-out (stale hint) or
 * the bundle never arrives, the effect removes the hint and the fallback pill
 * comes back, so the header never ends up with no account control at all.
 */
function Account({ fallback }: { fallback: ReactNode }) {
  const { isLoaded, isSignedIn } = useAuth();
  const clerkLost = useClerkLost();

  useEffect(() => {
    if (clerkLost || (isLoaded && !isSignedIn)) {
      document.documentElement.removeAttribute("data-clerk-session");
    }
  }, [clerkLost, isLoaded, isSignedIn]);

  if (!isLoaded || clerkLost || !isSignedIn) return <>{fallback}</>;

  return (
    <span className="hero-account">
      <UserButton
        showName
        appearance={{
          elements: {
            rootBox: { maxWidth: "100%" },
            userButtonBox: { maxWidth: "100%" },
            avatarBox: { width: "26px", height: "26px", minWidth: "26px" },
            userButtonOuterIdentifier: {
              color: "#101010",
              fontSize: "13px",
              fontWeight: "500",
              maxWidth: "62px",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
              paddingLeft: "6px",
            },
          },
        }}
      />
    </span>
  );
}

export default function HeroClerkAccount({ fallback }: { fallback: ReactNode }) {
  return (
    <ClerkProvider>
      <Account fallback={fallback} />
    </ClerkProvider>
  );
}
