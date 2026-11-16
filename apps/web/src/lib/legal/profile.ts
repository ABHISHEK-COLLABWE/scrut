/**
 * Who the legal documents speak for, and where to write.
 *
 * Replace `entity`, `address` and the email addresses with the registered
 * business details before launch — they are referenced by every document, so
 * changing them here changes the whole legal section in one edit.
 */
export const LEGAL_PROFILE = {
  product: "RepoRadar",
  entity: "RepoRadar",
  /** Short descriptor used in the first sentence of most documents. */
  entityKind: "the operator of RepoRadar",
  address: "the address we provide on request through the contact below",
  jurisdiction: "India",
  governingLaw: "the laws of India",
  courts: "the courts of India",
  privacyEmail: "privacy@getreporadar.app",
  supportEmail: "support@getreporadar.app",
  securityEmail: "security@getreporadar.app",
  legalEmail: "legal@getreporadar.app",
  updated: "28 October 2026",
} as const;

export const emailLink = (address: string) => `mailto:${address}`;
