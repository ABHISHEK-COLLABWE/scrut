/** Shared shape for every legal document page. */
export interface LegalSection {
  heading: string;
  paragraphs?: string[];
  bullets?: string[];
  table?: { head: string[]; rows: string[][] };
}

export interface LegalMeta {
  number: number;
  slug: string;
  title: string;
  /** One line for the index and the footer's title attribute. */
  short: string;
  tier: "Essential" | "High" | "Medium" | "Conditional";
}

export interface LegalBody {
  intro?: string[];
  sections: LegalSection[];
}

export type LegalSlug =
  | "privacy"
  | "terms"
  | "ai-security-disclaimer"
  | "source-code-upload-policy"
  | "acceptable-use"
  | "cookies"
  | "refund-cancellation"
  | "subscription-billing"
  | "data-retention-deletion"
  | "ai-processing"
  | "security-disclosure"
  | "copyright-ip"
  | "service-availability-support"
  | "dpa"
  | "subprocessors"
  | "sla";
