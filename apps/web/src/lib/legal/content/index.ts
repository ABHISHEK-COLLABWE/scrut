import { LEGAL_LINK_BY_SLUG } from "../links";
import type { LegalBody, LegalMeta, LegalSlug } from "../types";
import { ENTERPRISE_DOCS } from "./enterprise";
import { ESSENTIAL_DOCS } from "./essential";
import { HIGH_DOCS } from "./high";

/**
 * All sixteen documents, keyed by slug.
 *
 * The explicit `Record<LegalSlug, …>` annotation is the completeness check: a
 * new slug in the registry without a body, or a body without a registry entry,
 * fails the typecheck instead of shipping a blank legal page.
 */
export const LEGAL_CONTENT: Record<LegalSlug, LegalBody> = {
  ...ESSENTIAL_DOCS,
  ...HIGH_DOCS,
  ...ENTERPRISE_DOCS,
};

export function isLegalSlug(slug: string): slug is LegalSlug {
  return Object.prototype.hasOwnProperty.call(LEGAL_CONTENT, slug);
}

export function getLegalDocument(
  slug: string
): (LegalMeta & { slug: LegalSlug; body: LegalBody }) | null {
  if (!isLegalSlug(slug)) return null;
  const meta = LEGAL_LINK_BY_SLUG.get(slug);
  if (!meta) return null;
  return { ...meta, body: LEGAL_CONTENT[slug] };
}
