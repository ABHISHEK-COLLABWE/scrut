import Link from "next/link";
import BrandMark from "./BrandMark";
import LazyVideo from "./landing/LazyVideo";

type FooterLink = { label: string; href: string; external?: boolean };

/**
 * The footer's link columns. Same routes the header and the app use, so the
 * footer never drifts into a second navigation model.
 */
const COLUMNS: { title: string; links: FooterLink[] }[] = [
  {
    title: "Product",
    links: [
      { label: "The report", href: "/#product" },
      { label: "Pricing", href: "/#pricing" },
      { label: "FAQs", href: "/#faqs" },
    ],
  },
  {
    title: "Try it",
    links: [
      { label: "Live demo", href: "/scan/demo" },
      { label: "Dashboard", href: "/dashboard" },
      { label: "Start a free scan", href: "/dashboard" },
    ],
  },
];

/**
 * The closing frame: one full-viewport section that ends the page.
 *
 * The alpine panorama fills the upper stage behind the invitation and its CTA;
 * below it a solid black panel carries the brand, the link columns, a hairline
 * rule and the copyright row. Nothing is blurred and nothing is glass — the
 * panel is opaque, so the links keep their contrast whatever frame the video
 * happens to be on.
 *
 * `minimal` (the legal pages) drops the stage and the columns, leaving just the
 * black panel: those readers are already inside the site and their sidebar
 * carries the document index.
 */
export default function SiteFooter({ minimal = false }: { minimal?: boolean }) {
  return (
    <footer
      className={`scrut-footer${minimal ? " scrut-footer--minimal" : ""}`}
      id="site-footer"
    >
      {!minimal && (
        <div className="scrut-footer-stage">
          <div className="scrut-footer-media" aria-hidden="true">
            {/* The panorama is below the fold on every route: it costs one
                poster frame near the viewport, never a megabyte at load. */}
            <LazyVideo
              src="/footer-alpine.mp4"
              type="video/mp4"
              poster="/footer-alpine-poster.webp"
              ariaHidden
              rootMargin="600px 0px"
            />
            <div className="scrut-footer-scrim" />
          </div>

          <div className="scrut-footer-hero">
            <p className="scrut-footer-eyebrow">Ready when you are</p>
            <h2 className="scrut-footer-headline">
              Ship something you can defend.
            </h2>
            <p className="scrut-footer-lede">
              Scrut reads your AI-built project the way an attacker would —
              deterministic scanners and an AI red team, with evidence and a fix
              for every finding.
            </p>
            <Link href="/dashboard" prefetch={false} className="scrut-footer-cta">
              <span className="scrut-footer-roll">
                <span className="scrut-footer-roll-text">
                  Run your first scan
                </span>
                <span
                  className="scrut-footer-roll-text scrut-footer-roll-ghost"
                  aria-hidden="true"
                >
                  Run your first scan
                </span>
              </span>
            </Link>
          </div>
        </div>
      )}

      <div className="scrut-footer-panel">
        <div className="scrut-footer-panel-inner">
          <div className="scrut-footer-top">
            <div className="scrut-footer-brand">
              <Link
                href="/"
                className="scrut-footer-lockup"
                aria-label="Scrut home"
              >
                <BrandMark size={26} className="scrut-footer-mark" />
                <span className="scrut-footer-wordmark">Scrut</span>
              </Link>
              <p className="scrut-footer-tagline">
                Your next big idea deserves a secure launch.
              </p>
            </div>

            {!minimal && (
              <nav className="scrut-footer-nav" aria-label="Footer">
                {COLUMNS.map((col) => (
                  <div key={col.title} className="scrut-footer-col">
                    <h3>{col.title}</h3>
                    <ul>
                      {col.links.map((link) => (
                        <li key={link.label}>
                          {link.external ? (
                            <a href={link.href} target="_blank" rel="noreferrer">
                              {link.label}
                            </a>
                          ) : (
                            <Link href={link.href}>{link.label}</Link>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </nav>
            )}
          </div>

          <div className="scrut-footer-rule" aria-hidden="true" />

          <div className="scrut-footer-bottom">
            <p className="scrut-footer-copy">
              © 2026 Scrut. All rights reserved.{" "}
              <Link href="/legal" className="scrut-footer-legal-link">
                Legal
              </Link>
            </p>
            <div className="scrut-footer-socials">
              {/* Profile URLs are placeholders until the accounts exist —
                  swap each "#" for the real handle in one place. */}
              <a href="#" aria-label="Scrut on X">
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <path d="M17.53 3h3.02l-6.6 7.54L21.75 21h-6.06l-4.75-6.2L5.5 21H2.47l7.06-8.07L2.25 3h6.2l4.29 5.67L17.53 3zm-1.06 16.2h1.67L7.6 4.72H5.8l10.67 14.48z" />
                </svg>
              </a>
              <a
                href="#"
                className="scrut-footer-socials--stroke"
                aria-label="Scrut on Instagram"
              >
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  focusable="false"
                  strokeWidth="1.7"
                >
                  <rect x="3" y="3" width="18" height="18" rx="5.2" />
                  <circle cx="12" cy="12" r="4.1" />
                  <circle
                    cx="17.3"
                    cy="6.7"
                    r="1.15"
                    fill="currentColor"
                    stroke="none"
                  />
                </svg>
              </a>
              <a href="#" aria-label="Scrut on Facebook">
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <path d="M13.5 21v-8h2.7l.4-3.1h-3.1V7.9c0-.9.25-1.5 1.55-1.5h1.65V3.6c-.3-.04-1.3-.13-2.47-.13-2.45 0-4.13 1.5-4.13 4.25v2.37H7.4V13h2.7v8h3.4z" />
                </svg>
              </a>
              <a
                href="mailto:abhishekchoudhary1807@gmail.com"
                className="scrut-footer-socials--stroke"
                aria-label="Email Scrut"
              >
                <svg
                  viewBox="0 0 24 24"
                  aria-hidden="true"
                  focusable="false"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="2.5" y="4.5" width="19" height="15" rx="2.5" />
                  <path d="m3.5 6.5 8.5 6.5 8.5-6.5" />
                </svg>
              </a>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
