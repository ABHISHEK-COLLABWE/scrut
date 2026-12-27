/**
 * Who the legal documents speak for, and where to write.
 *
 * Replace `entity`, `address` and the email addresses with the registered
 * business details before launch — they are referenced by every document, so
 * changing them here changes the whole legal section in one edit.
 */
export const LEGAL_PROFILE = {
  product: "Orpe",
  entity: "Orpe",
  /** Short descriptor used in the first sentence of most documents. */
  entityKind: "the operator of Orpe",
  address: "the address we provide on request through the contact below",
  jurisdiction: "India",
  governingLaw: "the laws of India",
  courts: "the courts of India",
  privacyEmail: "privacy@orpe.xyz",
  supportEmail: "support@orpe.xyz",
  securityEmail: "security@orpe.xyz",
  legalEmail: "legal@orpe.xyz",
  updated: "28 October 2026",
} as const;

export const emailLink = (address: string) => `mailto:${address}`;
