import { Suspense } from "react";
import { SignInButton, SignUpButton, Show, UserButton } from "@clerk/nextjs";

/**
 * The navbar's account controls, shared by every header variant.
 *
 * `Show` reads the request, so it renders inside Suspense (rendering-modes
 * rule for Server Components). Signed out: Dim-sign text link + sign-up chip.
 * Signed in: the avatar's account menu, which carries sign-out with it —
 * there is no separate sign-out link to duplicate. Authentic state without
 * inventing a second brand row.
 */
const TEXT_LINK =
  "text-[13.5px] text-[#5A6070] transition-colors hover:text-[#0A0A0A]";
const CHIP =
  "inline-flex items-center rounded-lg border border-[#E8EBF2] bg-white px-3.5 py-2 text-[13.5px] font-medium text-[#0A0A0A] transition-colors hover:border-[#C9CFDD]";

export default function AuthControls() {
  return (
    <div className="flex items-center gap-4">
      <Suspense>
        <Show when="signed-out">
          {/* v7 buttons style only through their content — wrapping spans
              carry the header's link/chip classes.
              asChild is not part of the next-gen API. */}
          <SignInButton>
            <span className={TEXT_LINK}>Sign in</span>
          </SignInButton>
          <SignUpButton>
            <span className={`${CHIP} hidden sm:inline-flex`}>Sign up</span>
          </SignUpButton>
        </Show>
        <Show when="signed-in">
          <UserButton />
        </Show>
      </Suspense>
    </div>
  );
}
