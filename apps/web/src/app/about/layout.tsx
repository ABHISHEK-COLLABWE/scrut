import { ClerkProvider } from "@clerk/nextjs";
import type { ReactNode } from "react";

/**
 * Like /product, /about shares the public header with its signed-in account
 * controls, so Clerk's client context is scoped to this route rather than the
 * root layout.
 */
export default function AboutLayout({ children }: { children: ReactNode }) {
  return <ClerkProvider>{children}</ClerkProvider>;
}
