import Link from "next/link";
import { SUPPORT_EMAIL } from "@/lib/seo";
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
      { label: "How Orpe works", href: "/product" },
      { label: "The report", href: "/#product" },
      { label: "Pricing", href: "/#pricing" },
      { label: "FAQs", href: "/#faqs" },
    ],
  },
  {
    title: "Guides",
    links: [
      { label: "All guides", href: "/guides" },
      { label: "Vibe coding security", href: "/guides/vibe-coding-security" },
      {
        label: "Supabase security checklist",
        href: "/guides/supabase-security-checklist",
      },
    ],
  },
  {
    title: "Try it",
    links: [
      { label: "Live demo", href: "/scan/demo" },
      { label: "Early access", href: "/waitlist" },
      { label: "Dashboard", href: "/dashboard" },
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
      className={`orpe-footer${minimal ? " orpe-footer--minimal" : ""}`}
      id="site-footer"
    >
      {!minimal && (
        <div className="orpe-footer-stage">
          <div className="orpe-footer-media" aria-hidden="true">
            {/* The panorama is below the fold on every route: it costs one
                poster frame near the viewport, never a megabyte at load. */}
            <LazyVideo
              src="/footer-alpine.mp4"
              type="video/mp4"
              poster="/footer-alpine-poster.webp"
              ariaHidden
              rootMargin="600px 0px"
            />
            <div className="orpe-footer-scrim" />
          </div>

          <div className="orpe-footer-hero">
            <p className="orpe-footer-eyebrow">Ready when you are</p>
            <h2 className="orpe-footer-headline">
              Ship something you can defend.
            </h2>
            <p className="orpe-footer-lede">
              Orpe reads your AI-built project the way an attacker would —
              deterministic scanners and an AI red team, with evidence and a fix
              for every finding.
            </p>
            <Link href="/#pricing" prefetch={false} className="orpe-footer-cta">
              <span className="orpe-footer-roll">
                <span className="orpe-footer-roll-text">
                  Run your first scan
                </span>
                <span
                  className="orpe-footer-roll-text orpe-footer-roll-ghost"
                  aria-hidden="true"
                >
                  Run your first scan
                </span>
              </span>
            </Link>
          </div>
        </div>
      )}

      <div className="orpe-footer-panel">
        <div className="orpe-footer-panel-inner">
          <div className="orpe-footer-top">
            <div className="orpe-footer-brand">
              <Link
                href="/"
                className="orpe-footer-lockup"
                aria-label="Orpe home"
              >
                <BrandMark size={26} className="orpe-footer-mark" />
                <span className="orpe-footer-wordmark">Orpe</span>
              </Link>
              <p className="orpe-footer-tagline">
                Your next big idea deserves a secure launch.
              </p>
            </div>

            {!minimal && (
              <nav className="orpe-footer-nav" aria-label="Footer">
                {COLUMNS.map((col) => (
                  <div key={col.title} className="orpe-footer-col">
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

          <div className="orpe-footer-rule" aria-hidden="true" />

          <div className="orpe-footer-bottom">
            <p className="orpe-footer-copy">
              © 2026 Orpe. All rights reserved.{" "}
              <Link href="/about" className="orpe-footer-legal-link">
                About
              </Link>
              {" · "}
              <Link href="/legal" className="orpe-footer-legal-link">
                Legal
              </Link>
            </p>
            <div className="orpe-footer-socials">
              {/* No placeholder social profiles: an icon that goes nowhere is
                  worse than no icon. Add real accounts here (and to
                  Organization.sameAs) once they exist. */}
              <a
                href={`mailto:${SUPPORT_EMAIL}`}
                className="orpe-footer-socials--stroke"
                aria-label="Email Orpe"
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
