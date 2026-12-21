import { ClerkProvider } from "@clerk/nextjs";
import type { ReactNode } from "react";

/** The sign-in catch-all renders Clerk's own component. */
export default function SignInLayout({ children }: { children: ReactNode }) {
  return <ClerkProvider>{children}</ClerkProvider>;
}
