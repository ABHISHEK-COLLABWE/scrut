"use client";

import { SignInButton, SignUpButton, UserButton, useAuth } from "@clerk/nextjs";

/**
 * The navbar's account controls, shared by every header variant.
 *
 * Client island on purpose: reading auth state on the server (`<Show>`) makes
 * every route that renders the header dynamic, so the landing, product and
 * legal pages could never be cached. Here the page renders statically and this
 * widget resolves once clerk-js has loaded. Until then it shows two placeholder
 * pills carrying the real labels in transparent text, so the measured width is
 * exactly the width of the buttons that replace them — no layout shift when
 * auth resolves, and crawlers see the signed-out controls.
 *
 * Signed out: two dark filled buttons — the same treatment as the hero's
 * primary CTA, minus the arrow. Signed in: the avatar's account menu, which
 * carries sign-out with it — there is no separate sign-out link to duplicate.
 */
const BTN_SHAPE =
  "inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-[10px] px-4 py-2.5 font-display text-[14px] font-semibold sm:px-5";

const BTN = `${BTN_SHAPE} cursor-pointer bg-[#171717] text-white transition-colors hover:bg-[#2A2A2A]`;

const PLACEHOLDER = `${BTN_SHAPE} select-none bg-[#ECECEA] text-transparent`;

export default function AuthControls() {
  const { isLoaded, isSignedIn } = useAuth();

  if (!isLoaded) {
    return (
      <div className="flex items-center gap-3" aria-hidden="true">
        <span className={PLACEHOLDER}>Sign in</span>
        <span className={PLACEHOLDER}>Sign up</span>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3">
      {isSignedIn ? (
        <UserButton />
      ) : (
        <>
          {/* v7 buttons style only through their content — wrapping spans
              carry the button classes. asChild is not part of the
              next-gen API. */}
          <SignInButton>
            <span className={BTN}>Sign in</span>
          </SignInButton>
          <SignUpButton>
            <span className={BTN}>Sign up</span>
          </SignUpButton>
        </>
      )}
    </div>
  );
}
