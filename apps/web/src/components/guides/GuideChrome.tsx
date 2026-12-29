import Link from "next/link";
import { FOUNDER } from "@/lib/seo";

/**
 * Shared chrome for the editorial guides: breadcrumb, answer-first hero with
 * a real byline and visible dates, table of contents, FAQ and closing CTA.
 * Server components only — every word renders in the first HTML response.
 */

export type GuideBreadcrumb = { name: string; href?: string };
export type GuideFaqItem = { q: string; a: string };
export type GuideAction = {
  href: string;
  label: string;
  variant?: "primary" | "secondary";
};

/** ISO date → "29 December 2026", UTC so server and client agree. */
export function formatGuideDate(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(iso));
}

export function GuideBreadcrumbs({ items }: { items: GuideBreadcrumb[] }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="guide-breadcrumbs">
        {items.map((item, index) => (
          <li key={item.name}>
            {item.href ? (
              <Link href={item.href}>{item.name}</Link>
            ) : (
              <span aria-current="page">{item.name}</span>
            )}
            {index < items.length - 1 && (
              <span className="guide-breadcrumb-sep" aria-hidden="true">
                /
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function GuideHero({
  eyebrow,
  title,
  answer,
  publishedIso,
  updatedIso,
  breadcrumbs,
}: {
  eyebrow: string;
  title: string;
  answer: string;
  publishedIso: string;
  updatedIso: string;
  breadcrumbs: GuideBreadcrumb[];
}) {
  return (
    <header className="guide-hero">
      <div className="guide-container">
        <GuideBreadcrumbs items={breadcrumbs} />
        <p className="guide-eyebrow guide-hero-eyebrow">{eyebrow}</p>
        <h1 className="guide-h1">{title}</h1>
        <p className="guide-answer">{answer}</p>
        <p className="guide-byline">
          By{" "}
          <Link href="/about">{FOUNDER.name}</Link>, founder of Orpe
          <span className="guide-byline-sep" aria-hidden="true">
            ·
          </span>
          Published <time dateTime={publishedIso}>{formatGuideDate(publishedIso)}</time>
          <span className="guide-byline-sep" aria-hidden="true">
            ·
          </span>
          Updated <time dateTime={updatedIso}>{formatGuideDate(updatedIso)}</time>
        </p>
      </div>
    </header>
  );
}

export function GuideToc({ items }: { items: { id: string; label: string }[] }) {
  return (
    <aside className="guide-toc" aria-label="On this page">
      <p className="guide-toc-title">On this page</p>
      <ol>
        {items.map((item) => (
          <li key={item.id}>
            <a href={`#${item.id}`}>{item.label}</a>
          </li>
        ))}
      </ol>
    </aside>
  );
}

export function GuideFaq({ items }: { items: GuideFaqItem[] }) {
  return (
    <section id="faq" aria-labelledby="guide-faq-heading" className="guide-faq">
      <div className="guide-container">
        <p className="guide-eyebrow">FAQ</p>
        <h2 id="guide-faq-heading" className="guide-section-title">
          Frequently asked questions
        </h2>
        <div className="guide-faq-grid">
          {items.map((item) => (
            <section key={item.q} className="guide-faq-card">
              <h3>{item.q}</h3>
              <p>{item.a}</p>
            </section>
          ))}
        </div>
      </div>
    </section>
  );
}

export function GuideCta({
  title,
  body,
  actions,
}: {
  title: string;
  body: string;
  actions: GuideAction[];
}) {
  return (
    <section aria-labelledby="guide-cta-heading" className="guide-cta">
      <div className="guide-container">
        <div className="guide-cta-box">
          <div className="guide-cta-copy">
            <h2 id="guide-cta-heading">{title}</h2>
            <p>{body}</p>
          </div>
          <div className="guide-cta-actions">
            {actions.map((action) => (
              <Link
                key={`${action.href}-${action.label}`}
                href={action.href}
                prefetch={action.href.startsWith("/#") ? false : undefined}
                className={
                  action.variant === "secondary"
                    ? "guide-btn guide-btn--secondary"
                    : "guide-btn guide-btn--primary"
                }
              >
                {action.label}
              </Link>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
