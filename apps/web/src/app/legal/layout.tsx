import { ClerkProvider } from "@clerk/nextjs";
import type { ReactNode } from "react";

/**
 * Legal pages share the minimal site header, which carries the signed-in
 * account controls. Scope Clerk to the routes that render that header.
 */
export default function LegalLayout({ children }: { children: ReactNode }) {
  return <ClerkProvider>{children}</ClerkProvider>;
}
