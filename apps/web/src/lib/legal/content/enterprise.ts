import { LEGAL_PROFILE as P } from "../profile";
import type { LegalBody, LegalSlug } from "../types";

/**
 * Documents 14–16: the enterprise set.
 *
 * These describe terms that only bind anyone once executed — the DPA and SLA
 * are templates for a signed agreement, not public commitments. The
 * subprocessor list is a statement of fact and applies to every customer.
 */
export const ENTERPRISE_DOCS: Record<
  Extract<LegalSlug, "dpa" | "subprocessors" | "sla">,
  LegalBody
> = {
  dpa: {
    intro: [
      "This Data Processing Agreement (DPA) is a template for business customers. It becomes binding only when both parties sign it or reference it in an order form. Until then, the Privacy Policy and the rest of the public legal documents govern.",
      "When executed, this DPA supplements the Terms of Service and applies to personal data that Secura processes on the customer's behalf.",
    ],
    sections: [
      {
        heading: "Roles",
        paragraphs: [
          "The customer is the data controller (or a processor acting for another controller) and decides why and how personal data is processed. Secura is the processor. Where Secura determines the purpose and means of processing — for example, account data of the person who signs up — Secura acts as an independent controller under the Privacy Policy.",
        ],
      },
      {
        heading: "Scope and details of processing",
        table: {
          head: ["Item", "Detail"],
          rows: [
            ["Subject matter", "Provision of code and URL security scanning, reporting and related support."],
            ["Duration", "The term of the subscription, plus the deletion period in this DPA."],
            ["Categories of data subjects", "The customer's authorised users and any individuals whose data appears in uploaded code."],
            ["Categories of personal data", "Account identifiers (name, email, user id, avatar), uploaded code and files that may contain personal data, scan findings and metadata."],
            ["Special categories", "Not intentionally processed. Customers must not upload special-category data for processing unless separately agreed in writing."],
            ["Purpose", "Scanning, reporting, account management, support and security."],
          ],
        },
      },
      {
        heading: "Customer instructions",
        paragraphs: [
          "Secura processes personal data only on documented instructions from the customer, including those in the Terms of Service and product documentation, unless required to do otherwise by law. If a legal requirement compels processing against the customer's instructions, Secura will inform the customer unless the law forbids it.",
        ],
      },
      {
        heading: "Security measures",
        bullets: [
          "Encryption in transit (TLS) for all customer-facing and processor connections.",
          "Per-account authorisation on every report read or write, enforced by owner id.",
          "Least-privilege production access, authenticated staff access and logging of administrative actions.",
          "Isolation of credentials by environment; secrets are not stored in the codebase.",
          "Vendor selection with security review; subprocessors are listed publicly.",
        ],
      },
      {
        heading: "Subprocessors",
        paragraphs: [
          "The customer authorises the subprocessors in the Subprocessor List. Secura will give at least 30 days' notice of a new subprocessor by email to the customer's billing contact and will allow the customer to object on reasonable data-protection grounds. If an objection cannot be resolved, the customer may terminate the affected service and receive a pro-rata refund of prepaid fees.",
          "Secura remains responsible to the customer for its subprocessors' performance of their data-protection obligations.",
        ],
      },
      {
        heading: "International transfers",
        paragraphs: [
          "Where personal data is transferred outside the customer's jurisdiction, the parties will rely on appropriate safeguards — standard contractual clauses or an equivalent mechanism — and the subprocessor list identifies processing locations. Secura will provide the relevant clauses on request.",
        ],
      },
      {
        heading: "Assistance and data subject requests",
        paragraphs: [
          "Taking into account the nature of the processing, Secura will assist the customer in responding to data subject requests and in meeting obligations relating to security, breach notification, impact assessments and prior consultation. If a data subject contacts Secura directly about data the customer controls, Secura will redirect the request to the customer unless legally required to act.",
        ],
      },
      {
        heading: "Personal data breaches",
        paragraphs: [
          "Secura will notify the customer without undue delay after becoming aware of a personal data breach affecting the customer's data, and where feasible within 72 hours, with information the customer reasonably needs to meet its own obligations. Secura will take reasonable steps to contain and remediate the breach.",
        ],
      },
      {
        heading: "Deletion and return",
        paragraphs: [
          "On termination, Secura will delete or return the customer's personal data at the customer's choice, except where retention is required by law. Deletion follows the Data Retention & Deletion Policy: primary systems within 30 days and backups within 90 days.",
        ],
      },
      {
        heading: "Audit",
        paragraphs: [
          "Secura will make available information reasonably necessary to demonstrate compliance, including responses to security questionnaires and the public subprocessor and security documentation. On-site audits are available only under a separately agreed scope and confidentiality terms.",
        ],
      },
      {
        heading: "Liability",
        paragraphs: [
          "Each party's liability under this DPA is subject to the limitations in the Terms of Service, except where the law does not allow that limitation.",
        ],
      },
      {
        heading: "How to execute",
        paragraphs: [
          `Email ${P.legalEmail} with the legal entity name, registered address, signatory and the processing details you need covered. A countersigned copy will be returned for signature. This page is a summary; the executed document controls.`,
        ],
      },
    ],
  },

  subprocessors: {
    intro: [
      "Secura uses the vendors below to run the service. This list is current as of the date above and applies to every customer. Enterprise customers receive 30 days' notice before a new subprocessor starts processing their data.",
    ],
    sections: [
      {
        heading: "Current subprocessors",
        table: {
          head: ["Provider", "Purpose", "Data", "Location"],
          rows: [
            [
              "Vercel",
              "Application hosting, serverless functions, delivery and request logs.",
              "Account and scan requests, IP address, user agent, application logs.",
              "Global edge, primary processing in the United States.",
            ],
            [
              "Supabase",
              "Managed PostgreSQL database and automated backups.",
              "Account profile, scans, archives, findings, events, billing identifiers.",
              "The database region selected for the project (currently hosted on AWS).",
            ],
            [
              "Clerk",
              "Authentication, Google sign-in, email verification codes, session management.",
              "User id, email, name, avatar URL, session cookies, sign-in metadata.",
              "United States.",
            ],
            [
              "Cloudflare",
              "Bot and abuse challenges used by Clerk during sign-in.",
              "IP address and browser signals needed for the challenge.",
              "Global network.",
            ],
            [
              "Google",
              "Identity provider when you choose Sign in with Google.",
              "Your Google account identifier, email and profile name/avatar.",
              "Global.",
            ],
            [
              "Dodo Payments",
              "Merchant of record: checkout, subscriptions, invoices, tax, customer portal.",
              "Name, email, billing address, payment method data, subscription and invoice records.",
              "As disclosed by Dodo; card data is handled by Dodo and its payment partners.",
            ],
            [
              "OpenRouter",
              "AI gateway that routes model requests for the analysis stage.",
              "Source-code digest, scanner evidence, finding context.",
              "United States.",
            ],
            [
              "Model providers selected through OpenRouter",
              "Large language model inference for findings, explanations and fixes.",
              "Source-code digest, scanner evidence, finding context.",
              "Varies by model; the provider is selected per request.",
            ],
            [
              "Arcjet",
              "Bot detection, rate limiting and shield rules on protected endpoints.",
              "IP address, request metadata.",
              "United States.",
            ],
          ],
        },
      },
      {
        heading: "How model providers are selected",
        paragraphs: [
          "OpenRouter exposes many models from different providers. The scan pipeline selects providers from its configured pool and panel; each request names the model used. Provider terms govern retention and training for that request. We route to providers whose API terms do not use submitted content for training and we do not opt in to training.",
        ],
      },
      {
        heading: "Changes",
        paragraphs: [
          `We review this list when a vendor changes or a new one is added. Material additions are announced to enterprise customers by email at least 30 days before they process customer data. To subscribe to notices, email ${P.privacyEmail}.`,
        ],
      },
      {
        heading: "What is not shared",
        paragraphs: [
          "We do not share your sign-in credentials with any subprocessor (Clerk holds the credential itself), and we do not share payment card details with anyone other than Dodo and its payment partners.",
        ],
      },
    ],
  },

  sla: {
    intro: [
      "This Service Level Agreement is a template. It applies only when an enterprise customer and Secura sign an order form that incorporates it. Free and Pro subscriptions are not covered and carry no uptime commitment or service credits.",
    ],
    sections: [
      {
        heading: "Availability commitment",
        paragraphs: [
          "For a covered subscription, Secura will use commercially reasonable efforts to make the scanning service available at least 99.9% of the time in each calendar month, measured as the percentage of total minutes in the month during which the production API and scanning endpoints are able to accept and complete requests.",
          "Availability is measured at our monitoring points and excludes scheduled maintenance and the exclusions below.",
        ],
      },
      {
        heading: "Support response targets",
        table: {
          head: ["Severity", "Definition", "Initial response"],
          rows: [
            ["P1 — Critical", "The service is unavailable or scans fail for all users in the covered account.", "Within 1 hour, 24×7."],
            ["P2 — High", "A major function is degraded, or scans fail for a significant portion of requests.", "Within 4 business hours."],
            ["P3 — Normal", "A non-critical feature is impaired or a workaround exists.", "Within 1 business day."],
            ["P4 — Low", "Questions, documentation and feature requests.", "Within 3 business days."],
          ],
        },
      },
      {
        heading: "Service credits",
        paragraphs: [
          "If monthly availability falls below the commitment, the customer may request credits against the next invoice: 10% of the monthly fee for availability below 99.9% but at or above 99.0%, and 25% for availability below 99.0%. Credits are the sole remedy for missed availability and must be requested within 30 days of the end of the affected month with supporting evidence.",
          "The total credit for a month will not exceed 25% of that month's fee.",
        ],
      },
      {
        heading: "Exclusions",
        bullets: [
          "Scheduled maintenance announced at least 48 hours in advance, and emergency maintenance.",
          "Failures caused by the customer's code, targets, network, or misuse.",
          "Outages of third-party services outside our reasonable control, including the customer's identity provider.",
          "Force majeure, internet-wide incidents, and actions of government or law enforcement.",
          "Free evaluations, trials and beta features.",
        ],
      },
      {
        heading: "Support channels",
        paragraphs: [
          `Covered customers receive a named support address and, for P1 incidents, a direct escalation contact. The general channel remains ${P.supportEmail}.`,
        ],
      },
      {
        heading: "Term and changes",
        paragraphs: [
          "This SLA runs for the term of the order form that incorporates it. Changes require a signed amendment. If we fail to meet the commitment in three consecutive months, the customer may terminate the covered subscription for cause and receive a pro-rata refund of prepaid fees.",
        ],
      },
      {
        heading: "How to request an SLA",
        paragraphs: [
          `Email ${P.legalEmail} with the expected volume, support hours and availability requirement. This page is a summary; the executed order form controls.`,
        ],
      },
    ],
  },
};
