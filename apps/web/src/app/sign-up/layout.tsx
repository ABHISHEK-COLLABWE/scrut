import { ClerkProvider } from "@clerk/nextjs";
import type { ReactNode } from "react";

/** The sign-up catch-all renders Clerk's own component. */
export default function SignUpLayout({ children }: { children: ReactNode }) {
  return <ClerkProvider>{children}</ClerkProvider>;
}
