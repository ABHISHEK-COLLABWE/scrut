/**
 * The header's account-button classes, shared by the Clerk-aware
 * `AuthControls` island and the Clerk-free `SiteHeader staticAuth` links so
 * the two headers stay pixel-identical.
 */
export const AUTH_BUTTON_SHAPE =
  "inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-[10px] px-4 py-2.5 font-display text-[14px] font-semibold sm:px-5";

export const AUTH_BUTTON = `${AUTH_BUTTON_SHAPE} cursor-pointer bg-[#171717] text-white transition-colors hover:bg-[#2A2A2A]`;
