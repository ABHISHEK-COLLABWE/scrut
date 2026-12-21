import { ClerkProvider } from "@clerk/nextjs";
import type { ReactNode } from "react";

/**
 * The product page keeps the signed-in account controls in its header, so it
 * is one of the few public routes that needs Clerk's client context. The
 * landing does not, which is why the provider is scoped here instead of the
 * root layout.
 */
export default function ProductLayout({ children }: { children: ReactNode }) {
  return <ClerkProvider>{children}</ClerkProvider>;
}
