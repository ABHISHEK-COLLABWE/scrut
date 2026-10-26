import { Suspense } from "react";
import { SignInButton, SignUpButton, Show, UserButton } from "@clerk/nextjs";

/**
 * The navbar's account controls, shared by every header variant.
 *
 * `Show` reads the request, so it renders inside Suspense (rendering-modes
 * rule for Server Components). Signed out: two dark filled buttons — the
 * same treatment as the hero's primary CTA, minus the arrow. Signed in: the
 * avatar's account menu, which carries sign-out with it — there is no
 * separate sign-out link to duplicate. Authentic state without inventing a
 * second brand row.
 */
const BTN =
  "inline-flex cursor-pointer items-center justify-center rounded-[10px] bg-[#171717] px-5 py-2.5 font-display text-[14px] font-semibold text-white transition-colors hover:bg-[#2A2A2A]";

export default function AuthControls() {
  return (
    <div className="flex items-center gap-3">
      <Suspense>
        <Show when="signed-out">
          {/* v7 buttons style only through their content — wrapping spans
              carry the button classes.
              asChild is not part of the next-gen API. */}
          <SignInButton>
            <span className={BTN}>Sign in</span>
          </SignInButton>
          <SignUpButton>
            <span className={BTN}>Sign up</span>
          </SignUpButton>
        </Show>
        <Show when="signed-in">
          <UserButton />
        </Show>
      </Suspense>
    </div>
  );
}
