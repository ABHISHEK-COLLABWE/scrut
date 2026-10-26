import { Suspense } from "react";
import { SignInButton, SignUpButton, Show, UserButton } from "@clerk/nextjs";

/**
 * The navbar's account controls, shared by every header variant.
 *
 * `Show` reads the request, so it renders inside Suspense (rendering-modes
 * rule for Server Components). Signed out: two plain black text buttons —
 * the boxed chip was dropped in the AgenForce restyle. Signed in: the
 * avatar's account menu, which carries sign-out with it — there is no
 * separate sign-out link to duplicate. Authentic state without inventing a
 * second brand row.
 */
const BTN =
  "cursor-pointer text-[13.5px] font-medium text-[#0A0A0A] transition-opacity hover:opacity-60";

export default function AuthControls() {
  return (
    <div className="flex items-center gap-5">
      <Suspense>
        <Show when="signed-out">
          {/* v7 buttons style only through their content — wrapping spans
              carry the header's link classes.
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
