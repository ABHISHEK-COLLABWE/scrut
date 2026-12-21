import { LEGAL_PROFILE as P } from "../profile";
import type { LegalBody, LegalSlug } from "../types";
import { advertisedUploadMb } from "@/lib/upload-limit";
import {
  PRO_MONTHLY_USD,
  PRO_SCANS_PER_MONTH,
  PRO_YEARLY_USD,
  TRIAL_DAYS,
  TRIAL_SCANS_PER_DAY,
} from "@/lib/pricing";

/** Documents 7–13: money, retention, AI, security and the practical policies. */
export const HIGH_DOCS: Record<
  Extract<
    LegalSlug,
    | "refund-cancellation"
    | "subscription-billing"
    | "data-retention-deletion"
    | "ai-processing"
    | "security-disclosure"
    | "copyright-ip"
    | "service-availability-support"
  >,
  LegalBody
> = {
  "refund-cancellation": {
    intro: [
      "Pro is a recurring subscription billed by Dodo Payments, our merchant of record, monthly or annually depending on the plan you choose. This policy explains how cancellation and refunds work. It does not limit any consumer right you have under the law where you live.",
    ],
    sections: [
      {
        heading: "Cancelling",
        bullets: [
          "Open the dashboard and use Manage billing to open Dodo's customer portal, then cancel the subscription there.",
          "Cancellation stops future renewals. You keep Pro until the end of the period you have already paid for; after that date scanning stops and the live demo remains open.",
          "You can re-subscribe at any time; a new subscription starts a new billing period.",
          "Deleting your account does not automatically cancel a subscription. Cancel first, then close the account.",
        ],
      },
      {
        heading: "Refunds",
        bullets: [
          "We do not usually refund part of a billing period after it has started, because access has already been provided.",
          "If you were charged twice, charged after a valid cancellation, or charged without authorisation, contact us and we will investigate and refund the charge.",
          "If the service was materially unavailable or not as described, contact us within 14 days of the charge; we will make it right, which may include a refund or service credit.",
          "Where consumer law gives you a right to cancel or a refund, that right applies regardless of this policy.",
        ],
      },
      {
        heading: "How refunds are paid",
        paragraphs: [
          "Refunds are issued through Dodo Payments to the original payment method. Processing times depend on your bank and card network and are typically 5–10 business days after approval. Currency conversion differences are set by your bank.",
          `To request a refund, email ${P.supportEmail} from the address on your account with the payment date, the amount and the reason.`,
        ],
      },
      {
        heading: "Failed payments",
        paragraphs: [
          "If a renewal payment fails, Dodo may retry it. Your subscription may enter a past-due state with a short grace period, during which Pro features generally remain available while the retry is in progress. If payment continues to fail, the subscription is cancelled and scanning stops until a payment succeeds. Update your card in the billing portal to avoid interruption.",
        ],
      },
      {
        heading: "Chargebacks",
        paragraphs: [
          "Please contact us before starting a chargeback so we can resolve the issue directly. A chargeback opened without contact may result in suspension while the dispute is investigated.",
        ],
      },
    ],
  },

  "subscription-billing": {
    intro: [
      "This page sets out what each plan includes and how billing works. The price shown at checkout is the price that applies when you subscribe.",
    ],
    sections: [
      {
        heading: "Plans",
        table: {
          head: ["Plan", "Price", "Includes"],
          rows: [
            [
              "Pro — monthly",
              `USD ${PRO_MONTHLY_USD} per month`,
              `${PRO_SCANS_PER_MONTH} scans per UTC calendar month — repo, file or live URL — the full report and history.`,
            ],
            [
              "Pro — annual",
              `USD ${PRO_YEARLY_USD} per year`,
              "Same as Pro monthly, billed once a year.",
            ],
          ],
        },
      },
      {
        heading: "Fair use",
        paragraphs: [
          "Plans are for a single person or organisation. Automated or bulk use, resale, and attempts to avoid the monthly allowance are not permitted. We may apply rate limits to keep the service available to everyone; those limits apply to all plans and are described in the Service Availability & Support Policy.",
        ],
      },
      {
        heading: "Billing",
        bullets: [
          "Subscriptions renew automatically each month or each year, depending on the plan, until cancelled.",
          "Dodo Payments acts as merchant of record and handles the charge, tax, invoices and the customer portal.",
          "Prices are in US dollars unless checkout shows another currency. Taxes are calculated at checkout based on your location and are shown before payment.",
          "You authorise recurring charges to your chosen payment method until you cancel.",
        ],
      },
      {
        heading: "Upgrades and downgrades",
        paragraphs: [
          "Upgrading takes effect immediately; Dodo calculates any amount due at checkout. Downgrading or cancelling takes effect at the end of the current period, and no partial refund is issued for the remainder, except where law requires it.",
        ],
      },
      {
        heading: "Price changes",
        paragraphs: [
          "We may change subscription prices. We will give at least 30 days' notice by email before a new price applies to your renewal. If you do not want to continue at the new price, cancel before the renewal date; you keep access until the period you already paid for ends.",
        ],
      },
      {
        heading: "Payment failure and expiry",
        paragraphs: [
          "See the Refund & Cancellation Policy for failed payments. If a subscription lapses, Pro features stop and scanning is locked until a payment succeeds. Stored reports are not deleted because of a lapse; they follow the Data Retention & Deletion Policy.",
        ],
      },
      {
        heading: "Record keeping",
        paragraphs: [
          "We keep subscription records (plan, status, renewal date, Dodo identifiers) for as long as needed to provide the service and to meet tax and accounting obligations. Card data is held by Dodo, not by us.",
        ],
      },
    ],
  },

  "data-retention-deletion": {
    intro: [
      "This policy explains how long we keep each kind of data and how deletion works. Where a legal obligation requires us to keep something longer, that obligation overrides the periods below.",
    ],
    sections: [
      {
        heading: "Retention periods",
        table: {
          head: ["Data", "Retained", "Why"],
          rows: [
            [
              "Account profile (email, name, avatar, Clerk id)",
              "While the account is open, then up to 30 days after a deletion request",
              "Enough time to process the request and unwind backups.",
            ],
            [
              "Scans, findings and events",
              "Until you delete the scan or close the account",
              "Your report history. Older runs of the same project are removed automatically when you re-scan that project.",
            ],
            [
              "Uploaded archive",
              "Deleted when the scan finishes",
              "The scanners need it only while the scan runs; the report does not.",
            ],
            [
              "Waitlist email",
              "Until you ask to be removed, or 24 months after collection",
              "Occasional product updates; removed on request.",
            ],
            [
              "Application and access logs",
              "Short-lived, according to our hosting provider's log retention",
              "Security, debugging and abuse investigation.",
            ],
            [
              "Database backups",
              "Rolling backups that age out within 90 days",
              "Disaster recovery.",
            ],
            [
              "Billing and tax records",
              "As required by tax and accounting law",
              "Legal obligation.",
            ],
          ],
        },
      },
      {
        heading: "How deletion works",
        bullets: [
          "Findings: delete an individual finding from the dashboard immediately.",
          "Scans: deleting a scan removes its findings and events by cascade. The uploaded archive was already deleted when the scan finished.",
          "Account: email us to close the account. We delete the profile and associated scans from the primary database within 30 days. Backups containing the data age out within 90 days.",
          "Waitlist: reply to any email or use the removal address in it; we remove the entry promptly.",
        ],
        paragraphs: [
          `To request deletion, email ${P.privacyEmail} from the address on your account. We may ask you to verify control of the account before acting.`,
        ],
      },
      {
        heading: "What survives deletion",
        paragraphs: [
          "We may retain limited records where the law requires it (for example, tax invoices), where needed to resolve a dispute, prevent fraud or abuse, or enforce our terms. Retained records are limited to what is necessary and are not used to rebuild your account.",
        ],
      },
      {
        heading: "Superseded scans",
        paragraphs: [
          "Uploading a new scan of the same project replaces earlier completed runs of that project; their findings and events are deleted at that point. This keeps the history useful instead of stacking duplicates. Renaming the project creates a separate history.",
        ],
      },
    ],
  },

  "ai-processing": {
    intro: [
      "Scrut uses third-party AI models to review code. This page names the categories of providers involved, what data they receive, and what we can and cannot control about their retention.",
    ],
    sections: [
      {
        heading: "How AI fits into a scan",
        paragraphs: [
          "Deterministic scanners run first and produce evidence: leaked secrets, unsafe calls, dependency problems, configuration issues. For the AI stage, we send a digest of relevant source files together with that evidence to Groq's inference API, which runs the selected model and returns its analysis. A scan may use a panel of models from different families, and their findings are merged and compared.",
        ],
      },
      {
        heading: "What is sent",
        table: {
          head: ["Data", "Sent to providers?", "Notes"],
          rows: [
            ["Source code and file paths", "Yes, as a digest", "Truncated to the budget the model can handle; only relevant files."],
            ["Scanner evidence and findings", "Yes", "Needed for the model to judge exploitability and write fixes."],
            ["Project name", "Sometimes", "Used as context when included in the archive or upload form."],
            ["Account email or name", "No", "Not included in model requests."],
            ["Payment data", "No", "Never leaves Dodo."],
            ["Sign-in credentials", "No", "Clerk holds them; we never see your password."],
          ],
        },
      },
      {
        heading: "Providers and their practices",
        paragraphs: [
          "Groq hosts the models we call and its API terms govern the request. The models available change as the catalogue changes. Groq retains inference data for up to 30 days for reliability and states that it does not train on customer inputs; Zero Data Retention is available. Treat uploaded code as disclosed to a third party.",
          "Where a provider is located outside your country, processing involves an international transfer. The Subprocessor List names Groq and explains how models are selected.",
        ],
      },
      {
        heading: "What we do not do",
        bullets: [
          "We do not train our own models on your uploaded code.",
          "We do not sell your code or use it for advertising.",
          "We do not ask providers to retain your code beyond what their API terms require.",
          "We do not include your identity in a model request unless a file you uploaded contains it.",
        ],
      },
      {
        heading: "Retention by providers",
        paragraphs: [
          "Provider retention is not something we can delete on your behalf beyond the retention period in their terms. If your code contains something you cannot share with a third-party model provider, do not upload it. Deleting a scan removes our copy; the provider's copy follows its own schedule.",
        ],
      },
      {
        heading: "Questions",
        paragraphs: [
          `For the current provider list, enterprise routing options, or a data processing agreement, email ${P.privacyEmail}.`,
        ],
      },
    ],
  },

  "security-disclosure": {
    intro: [
      "We welcome good-faith security research on Scrut. This policy explains what is in scope, how to report, and what you can expect from us.",
    ],
    sections: [
      {
        heading: "Scope",
        bullets: [
          "In scope: the Scrut web application, its API routes, authentication and billing flows, and infrastructure we operate.",
          "Out of scope: our customers' applications (report those to their owners), third-party services we use (report to that vendor), social engineering of our staff, and denial-of-service testing.",
        ],
      },
      {
        heading: "How to report",
        paragraphs: [
          `Email ${P.securityEmail} with a clear description, reproduction steps, the impact you believe it has, and any proof-of-concept. Do not attach other people's data. If you need an encrypted channel, say so and we will arrange one.`,
        ],
      },
      {
        heading: "Ground rules",
        bullets: [
          "Do not access, modify or exfiltrate data that is not yours.",
          "Do not degrade, overload or disrupt the service, including automated scanning at scale.",
          "Do not attack our subprocessors or use a finding to pivot into their infrastructure.",
          "Keep the report private until we agree on disclosure.",
          "Stop testing and tell us immediately if you encounter personal data or a live secret.",
        ],
      },
      {
        heading: "Safe harbour",
        paragraphs: [
          "If you follow this policy in good faith, we will not pursue legal action or ask law enforcement to act against you for the research itself, and we will say so in writing if asked. This does not protect conduct that is unlawful independently of the research, such as extortion or data theft.",
        ],
      },
      {
        heading: "What happens next",
        bullets: [
          "We acknowledge reports within 3 business days.",
          "We triage and confirm severity within 10 business days.",
          "We aim to fix critical issues as soon as practical, and we keep you updated on progress.",
          "We coordinate disclosure: we aim to publish or agree on a disclosure date within 90 days of the report, sooner if a fix ships earlier.",
          "We credit researchers who ask to be credited, once a fix is available.",
        ],
        paragraphs: [
          "We do not currently run a paid bounty programme. We may offer recognition or credit instead.",
        ],
      },
      {
        heading: "Contact",
        paragraphs: [`Security reports: ${P.securityEmail}. General support: ${P.supportEmail}.`],
      },
    ],
  },

  "copyright-ip": {
    intro: [
      "This policy explains who owns what when you use Scrut: your code, the reports we generate about it, and the platform itself.",
    ],
    sections: [
      {
        heading: "You own your code",
        paragraphs: [
          "You retain all rights in the code, files and other material you upload. We do not claim ownership of it. We receive only the limited licence described in the Terms of Service: to host, process, analyse and display it so we can provide the service to you. That licence ends when the material is deleted, except for backups that have not aged out and records we must keep by law.",
        ],
      },
      {
        heading: "You own your reports",
        paragraphs: [
          "The findings and report generated for your scan are yours to use, including commercially, inside or outside your organisation. You do not need to credit Scrut, though we appreciate it. Reports may embed our prompts, model output and interface text; the licence to use the report does not transfer ownership of the underlying platform.",
        ],
      },
      {
        heading: "We own the platform",
        paragraphs: [
          "The Scrut name, logo, interface, scanners, prompts, documentation, and the selection and arrangement of the service are owned by us or our licensors and are protected by copyright, trademark and other laws. You may not copy, modify, reverse engineer or redistribute the platform except as allowed by law or by a written agreement.",
        ],
      },
      {
        heading: "Aggregated data",
        paragraphs: [
          "We may use aggregated, de-identified statistics about usage and findings to operate and improve the service and to describe it publicly. Such data does not identify you and does not reproduce your code.",
        ],
      },
      {
        heading: "Trademarks",
        paragraphs: [
          "Do not use the Scrut name or logo in a way that suggests endorsement, partnership or sponsorship without our written permission. Fair, descriptive references are welcome.",
        ],
      },
      {
        heading: "Reporting infringement",
        paragraphs: [
          `If you believe material on Scrut infringes your copyright, email ${P.legalEmail} with: your contact details, identification of the work, the location of the allegedly infringing material, a statement that you have a good-faith belief the use is unauthorised, a statement that the information is accurate and you are authorised to act, and your signature.`,
          "We will review the notice, remove or disable access to material where appropriate, and notify the account holder, who may submit a counter-notice. Repeated infringement can lead to account termination. We may ask for additional information required by the applicable law, including the Copyright Act, 1957 (India) and the Digital Millennium Copyright Act where it applies.",
        ],
      },
      {
        heading: "Feedback",
        paragraphs: [
          "If you send us a suggestion, you allow us to use it without obligation or compensation. Do not send us confidential material in a suggestion.",
        ],
      },
    ],
  },

  "service-availability-support": {
    intro: [
      "Scrut runs on managed infrastructure and is offered on a best-effort basis. This page explains what that means for availability, maintenance and support.",
    ],
    sections: [
      {
        heading: "Availability",
        paragraphs: [
          "We aim to keep the service available continuously, but we do not offer an uptime guarantee on the Free or Pro plans, and no service credit applies. Enterprise customers may enter a separate SLA under a signed order form; without one, this page applies.",
        ],
      },
      {
        heading: "Dependencies",
        paragraphs: [
          "Scans depend on hosting, database, authentication, bot protection, payment and AI providers. An outage at one of them can interrupt part of the service even when our own systems are healthy. Where a dependency is degraded, the app may retry, queue or fail the affected step and explain the failure in the scan.",
        ],
      },
      {
        heading: "Maintenance",
        paragraphs: [
          "We may perform maintenance at any time. Where a maintenance window is expected to interrupt the service materially, we will try to announce it in advance in the app or by email, and to schedule it outside peak hours where practical. Emergency maintenance may happen without notice.",
        ],
      },
      {
        heading: "Service limits",
        bullets: [
          `Uploads up to ${advertisedUploadMb()} MB; files that cannot be parsed are skipped.`,
          "Scans are subject to per-account and per-IP rate limits to prevent abuse.",
          "AI stages have timeouts and may fall back or fail if a model provider is unavailable.",
          "Live URL scans are available during the free trial and on Pro, and are limited to public HTTP(S) targets.",
          `There is no free tier outside the trial: new accounts get a ${TRIAL_DAYS}-day free trial with ${TRIAL_SCANS_PER_DAY} scans a day of any kind (repo, file or live URL); after that the app is locked until Pro is purchased. The live demo is open to everyone; Pro includes a fixed number of scans per UTC calendar month.`,
        ],
      },
      {
        heading: "Support",
        bullets: [
          `Email ${P.supportEmail} for account, billing and scanning questions.`,
          "We aim to acknowledge support requests within 2 business days and to resolve most issues within 5 business days.",
          "Include your account email, the scan id if relevant, and what you expected to happen.",
          "Security issues go to the Security Disclosure Policy address; do not send vulnerability details to general support.",
        ],
      },
      {
        heading: "Changes",
        paragraphs: [
          "We may change or discontinue features. If a change materially reduces what a paid plan includes, we will give notice and, where appropriate, a pro-rata refund or the option to cancel.",
        ],
      },
    ],
  },
};
