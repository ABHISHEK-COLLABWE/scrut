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

/**
 * Documents 1–6: the essential set plus cookies.
 *
 * Every statement here describes how the shipped product behaves: Clerk for
 * identity, Convex for scans and findings, Dodo as merchant of record,
 * Groq for model calls. If one of those changes, the corresponding
 * sentences change with it.
 */
export const ESSENTIAL_DOCS: Record<
  Extract<
    LegalSlug,
    | "privacy"
    | "terms"
    | "ai-security-disclaimer"
    | "source-code-upload-policy"
    | "acceptable-use"
    | "cookies"
  >,
  LegalBody
> = {
  privacy: {
    intro: [
      `Scrut is a hosted service that reviews the security of application code you upload or a public URL you ask it to scan. This policy explains what personal data we collect, why we collect it, who processes it, and the choices you have.`,
      `It covers the website, the dashboard, the scanning service and support. It does not cover third-party sites we link to.`,
    ],
    sections: [
      {
        heading: "What we collect",
        bullets: [
          "Account data: your Clerk user id, email address, name, profile image URL, and whether your email is verified. Sign-in runs through Clerk using Google or a one-time email code; we never see or store your Google password.",
          `Scan content: the archive or folder you upload (up to ${advertisedUploadMb()} MB), the file names and paths inside it, the public URL you ask us to scan, scanner evidence, findings, and the generated report.`,
          "Billing data: your Dodo customer and subscription ids, plan, subscription status and renewal date. Card details are entered on Dodo's hosted checkout and never reach our servers.",
          "Technical data: IP address, approximate location derived from it, browser and device information, and request timestamps, used for rate limiting, abuse prevention and debugging.",
          "Support data: whatever you include when you email us.",
        ],
      },
      {
        heading: "How we use it",
        bullets: [
          "Provide the service: run scans, generate findings, show your history, and enforce the free and Pro limits.",
          "Keep it secure: rate-limit requests, block automated abuse, investigate incidents, and detect misuse of the live URL scanner.",
          "Bill you: create checkout sessions, mirror subscription status, and open the customer portal.",
          "Support you: answer questions and troubleshoot failures.",
          "Comply with law and enforce our terms.",
        ],
      },
      {
        heading: "What we do not do",
        bullets: [
          "We do not sell personal data, and we do not use uploaded code or reports for advertising.",
          "We do not use your code to train AI models ourselves. Third-party model providers receive a digest of the code to produce a scan result; their own retention and training practices are described in the Third-Party AI Processing Disclosure.",
          "We do not read your source code manually except where you ask us to for support, or where necessary to investigate a security incident or legal requirement.",
        ],
      },
      {
        heading: "Legal bases",
        paragraphs: [
          "Where data protection law requires a legal basis, we rely on: performance of a contract (providing scans and subscriptions), legitimate interests (security, abuse prevention, product reliability), compliance with legal obligations (billing and tax records), and consent where we ask for it (for example, optional product email). You can withdraw consent at any time without affecting processing already carried out.",
          "If you are in India, we process personal data in line with the Digital Personal Data Protection Act, 2023, including the requirement to process it only for the purposes stated here.",
        ],
      },
      {
        heading: "Who we share it with",
        paragraphs: [
          "We share data with service providers that help us run Scrut: hosting, database, authentication, payments, bot protection and AI inference. The current list, with purposes and processing locations, is in the Subprocessor List. Those providers act on our instructions or as independent controllers where their terms say so (for example, a payment processor's own regulatory obligations).",
          "We may also disclose data if required by law, to protect rights and safety, or as part of a merger or acquisition, in which case this policy continues to apply until you are notified otherwise.",
        ],
      },
      {
        heading: "International transfers",
        paragraphs: [
          "Our providers operate in several countries, so your data may be processed outside the country where you live. Where required, we rely on appropriate safeguards such as standard contractual clauses offered by those providers. Contact us for details of the safeguards relevant to your data.",
        ],
      },
      {
        heading: "Retention",
        paragraphs: [
          "Scans, findings and reports stay in your account until you delete them or close the account, except that superseded runs of the same project are removed automatically when you scan that project again. Uploaded archives are deleted as soon as their scan finishes. Logs and backups are kept for shorter, fixed periods. The Data Retention & Deletion Policy sets out the periods and the exceptions.",
        ],
      },
      {
        heading: "Your rights",
        bullets: [
          "Access a copy of your personal data and information about how it is processed.",
          "Correct inaccurate account details.",
          "Delete your account and associated scan data, subject to records we must keep by law.",
          "Object to or restrict certain processing, and withdraw consent where we relied on it.",
          "Portability: receive your account data and reports in a usable format.",
          "Complain to your local data protection authority. In India, that is the Data Protection Board of India.",
        ],
        paragraphs: [
          `To exercise a right, email ${P.privacyEmail} from the address on your account. We respond within 30 days unless the law sets a different period.`,
        ],
      },
      {
        heading: "Security",
        paragraphs: [
          "We use encryption in transit, access controls, per-account ownership checks on every report, and least-privilege credentials. No system is perfectly secure; if you believe your account has been compromised, contact us immediately. Our Security Disclosure Policy explains how to report a vulnerability in Scrut itself.",
        ],
      },
      {
        heading: "Children",
        paragraphs: [
          "Scrut is a developer tool and is not directed at children. You must be at least 18, or the age of majority where you live, to create an account.",
        ],
      },
      {
        heading: "Changes and contact",
        paragraphs: [
          `We may update this policy as the service changes. Material changes will be announced in the app or by email before they take effect, and the date at the top of this page will change.`,
          `Controller: ${P.entity}. Privacy contact: ${P.privacyEmail}.`,
        ],
      },
    ],
  },

  terms: {
    intro: [
      `These terms are an agreement between you and ${P.entity} for the use of the service. By creating an account, uploading a project or paying for Pro, you accept them. If you are entering into this agreement for an organisation, you confirm you are authorised to bind it.`,
    ],
    sections: [
      {
        heading: "The service",
        paragraphs: [
          "Scrut analyses application code and, on Pro, a public URL you nominate. It combines deterministic scanners with AI models to produce findings, explanations and suggested fixes. Scan output is informational and is subject to the AI Security Disclaimer; a completed scan is not a guarantee that an application is secure.",
        ],
      },
      {
        heading: "Accounts",
        bullets: [
          "You must be at least 18 and provide accurate account information.",
          "You are responsible for activity under your account and for keeping access to your sign-in method secure.",
          "One person or organisation per account. Do not share credentials or resell access without our written agreement.",
          "Notify us promptly if you believe your account has been compromised.",
        ],
      },
      {
        heading: "Plans and payment",
        paragraphs: [
          `New accounts start with a ${TRIAL_DAYS}-day free trial (${TRIAL_SCANS_PER_DAY} scans a day of any kind — repo, file or live URL). After the trial the app locks until you purchase Pro, a recurring subscription billed through Dodo Payments, our merchant of record, at the price shown at checkout (currently USD ${PRO_MONTHLY_USD} per month for ${PRO_SCANS_PER_MONTH} scans, or USD ${PRO_YEARLY_USD} per year). The live demo is open to everyone. Subscription details, renewal, cancellation and price changes are in the Subscription & Billing Terms; refunds are in the Refund & Cancellation Policy.`,
          "Third-party fees (for example, data charges) are your responsibility.",
        ],
      },
      {
        heading: "Your content",
        paragraphs: [
          "You keep ownership of the code, files and other material you upload, and of the reports generated about it. You grant us a limited licence to host, copy, parse, transmit to our processors, analyse and display that material solely to provide and secure the service. That licence ends when the material is deleted, except for backups that have not yet aged out and records we must retain by law.",
          "You confirm you have the right to upload the material and to ask for it to be scanned.",
        ],
      },
      {
        heading: "Acceptable use",
        paragraphs: [
          "Your use of Scrut is subject to the Acceptable Use Policy. In particular, you may only scan systems you own or are authorised in writing to test. We may suspend or terminate access, with or without notice, if we reasonably believe you are attacking third parties, distributing malware, attempting to break our limits, or otherwise endangering the service or other people.",
        ],
      },
      {
        heading: "Third-party services",
        paragraphs: [
          "Scrut depends on services such as Clerk for sign-in, Dodo for payments, hosting and database providers, and AI model providers. Their terms also apply to your use of those parts. We are not responsible for third-party services outside our control, but we choose them with care and describe the data flows in the Subprocessor List.",
        ],
      },
      {
        heading: "Intellectual property",
        paragraphs: [
          `We own the Scrut platform, its interface, scanners, prompts, documentation and branding. The Copyright & Intellectual Property Policy explains the boundaries, including how to report infringement.`,
        ],
      },
      {
        heading: "Suspension and termination",
        paragraphs: [
          "You may stop using Scrut at any time and may cancel Pro from the billing portal. We may suspend or terminate your account for material breach of these terms, non-payment, legal requirements, or conduct that threatens the service or others. Where practical, we will give notice and an opportunity to export your reports first.",
          "On termination, your right to use the service ends. Sections that by their nature survive (ownership, disclaimers, liability, disputes) continue to apply.",
        ],
      },
      {
        heading: "Disclaimers",
        paragraphs: [
          "To the maximum extent permitted by law, the service is provided \"as is\" and \"as available\", without warranties of merchantability, fitness for a particular purpose, accuracy, or non-infringement. We do not warrant that scans will find every vulnerability, that findings are accurate, or that the service will be uninterrupted or error-free. Nothing in these terms excludes warranties or rights that cannot be excluded by law, including consumer rights.",
        ],
      },
      {
        heading: "Limitation of liability",
        paragraphs: [
          "To the maximum extent permitted by law, we are not liable for indirect, incidental, special, consequential or punitive damages, or for lost profits, revenue, data, goodwill or business opportunity, even if advised of the possibility. Our total liability arising out of or relating to the service is limited to the greater of (a) the amount you paid us in the twelve months before the event giving rise to the claim, or (b) USD 50.",
          "These limits do not apply to fraud, wilful misconduct, death or personal injury caused by negligence, or any liability that cannot lawfully be limited.",
        ],
      },
      {
        heading: "Indemnity",
        paragraphs: [
          "You will defend and indemnify us against third-party claims arising from material you upload, targets you ask us to scan without authorisation, or your breach of the Acceptable Use Policy, to the extent permitted by law.",
        ],
      },
      {
        heading: "Governing law and disputes",
        paragraphs: [
          `These terms are governed by ${P.governingLaw}, without regard to conflict-of-law rules. The parties will first try to resolve a dispute in good faith for 30 days. If that fails, ${P.courts} have exclusive jurisdiction, except that either party may seek injunctive relief in any competent court. Nothing here prevents you from bringing a claim in a court that consumer law gives you the right to use.`,
        ],
      },
      {
        heading: "Changes and general",
        paragraphs: [
          `We may update these terms as the service evolves. Material changes will be announced in the app or by email before they take effect. If you do not agree, stop using the service and cancel any subscription before the change takes effect.`,
          `If a provision is unenforceable, the rest remains in force. A failure to enforce is not a waiver. These terms, together with the policies linked from the footer, are the entire agreement about the service. Contact: ${P.supportEmail}.`,
        ],
      },
    ],
  },

  "ai-security-disclaimer": {
    intro: [
      `Scrut combines deterministic scanners with large language models. Both can be wrong, and both can miss things. This page explains what a Scrut report does and does not mean, in plain terms.`,
    ],
    sections: [
      {
        heading: "Findings are probabilistic",
        paragraphs: [
          "AI models produce plausible answers, not proofs. A finding may be a false positive: code that looks dangerous but is safe in context. A scan may also miss a real vulnerability, because the code that matters was not in the uploaded archive, the model did not connect two files, or the attack requires knowledge the scan did not have.",
          "Deterministic scanners are more repeatable, but they only detect the patterns they are built for and can misread generated or unusual code.",
        ],
      },
      {
        heading: "What a clean scan means",
        paragraphs: [
          "A scan with no findings means the pipeline did not detect a problem in the material it analysed. It does not mean your application is secure, compliant, or free of vulnerabilities. It is not a penetration test of a running system, not a code audit by a human, and not a certification under SOC 2, ISO 27001, PCI DSS or any other standard.",
        ],
      },
      {
        heading: "You must review the output",
        paragraphs: [
          "Treat every finding and every suggested fix as a lead. Check it against your code, test the fix, and use a qualified human for security decisions that matter. Do not paste generated fixes into production without reading them. Do not rely on Scrut as your only security control.",
        ],
      },
      {
        heading: "Live URL scans are limited",
        paragraphs: [
          "A live URL scan sends requests to a public HTTP(S) target you nominate. It does not authenticate, does not test infrastructure you cannot reach, and must only be used against systems you own or are authorised to test. See the Acceptable Use Policy.",
        ],
      },
      {
        heading: "No warranty; your responsibility",
        paragraphs: [
          "The service is provided without a warranty of accuracy or completeness, as set out in the Terms of Service. You are responsible for the security of your applications and for verifying anything you act on. To the extent permitted by law, we are not liable for decisions you make based on a scan.",
        ],
      },
    ],
  },

  "source-code-upload-policy": {
    intro: [
      "This policy describes exactly what happens to the code you upload, because a security product should be explicit about how it handles other people's source code. It is part of your agreement with us and should be read with the Privacy Policy and the Data Retention & Deletion Policy.",
    ],
    sections: [
      {
        heading: "What you can upload",
        bullets: [
          `A ZIP archive, or a folder the browser zips for you, up to ${advertisedUploadMb()} MB.`,
          "node_modules and similar dependency directories are skipped automatically, and binary assets such as images, video and archives are never extracted. Dependency checks use the lockfile and manifest files instead.",
          "Do not upload data you are not allowed to share with us or our processors, including third-party code you are not licensed to process, or production secrets you have not rotated.",
        ],
      },
      {
        heading: "How it is processed",
        bullets: [
          "The archive is held in private storage that only the scan service can reach, and is deleted automatically as soon as the scan finishes.",
          "The pipeline reads the archive in memory, inventories source files, and runs deterministic scanners.",
          "For the AI stage, a digest of relevant source files and scanner evidence is sent to Groq's inference API. The full archive is not sent wholesale.",
          "Findings, explanations, events and a summary are written to the database and shown only to the account that owns the scan.",
        ],
      },
      {
        heading: "Who can access it",
        paragraphs: [
          "Access is limited to the account owner and to a small number of staff or contractors who need it to operate the service, investigate abuse, respond to your support request, or comply with law. Every report read in the app is scoped by owner id, so one account cannot read another's scan.",
          "We do not browse customer code for interest, advertising, model training or resale.",
        ],
      },
      {
        heading: "Secrets and sensitive data",
        paragraphs: [
          "Scanners look for leaked credentials, and findings may quote a fragment of a secret as evidence. If a real secret is exposed in your code, rotate it. Deleting the finding or the scan removes it from your view and from our primary database, but assume that anything you uploaded may already have been seen by a third-party processor until deletion completes and backups age out.",
        ],
      },
      {
        heading: "Storage and deletion",
        bullets: [
          "A scan, its findings and its events stay until you delete the scan or close your account. The uploaded archive is not part of that history: it is deleted as soon as the scan finishes.",
          "Re-scanning the same project automatically removes older completed runs of that project, including their findings and events.",
          "Individual findings can be deleted from the dashboard at any time.",
          "Account deletion removes your scans, findings and events from the primary database within 30 days, with backups aging out within 90 days. An archive still held for a running scan is deleted when that scan ends.",
          "Billing records and security logs may be kept longer where law or fraud prevention requires it.",
        ],
      },
      {
        heading: "No training, no sale",
        paragraphs: [
          "We do not use your uploaded code to train our own models and we do not sell it. Third-party model providers receive code excerpts only to generate a result for your scan. Our inference provider, Groq, retains inference data for up to 30 days for reliability and states that it does not train on customer inputs; Zero Data Retention is available. Their terms are described in the Third-Party AI Processing Disclosure; treat uploaded code as disclosed to a third party.",
        ],
      },
      {
        heading: "Security",
        paragraphs: [
          "Data is encrypted in transit, credentials are scoped per environment, and access to production systems requires authenticated, logged staff access. If a breach affects your uploaded data, we notify you without undue delay and describe what was affected.",
        ],
      },
    ],
  },

  "acceptable-use": {
    intro: [
      "Scrut is an attack tool. Used on your own systems, that is the point. Used on someone else's, it is a problem for them and for you. This policy sets the boundary.",
    ],
    sections: [
      {
        heading: "Authorised targets only",
        paragraphs: [
          "You may scan code you own or are licensed to review, and you may run a live URL scan only against a system you own or have explicit written permission to test. Permission must cover the specific testing you ask Scrut to perform. If you are unsure, do not scan.",
          "You are responsible for complying with the law where the target is located, including computer-misuse and unauthorised-access laws.",
        ],
      },
      {
        heading: "Prohibited conduct",
        bullets: [
          "Scanning, probing or attacking third-party systems without authorisation.",
          "Uploading malware, ransomware, destructive code, or content designed to harm our systems or processors.",
          "Attempting to access other accounts, other customers' scans, or data you are not entitled to see.",
          "Bypassing rate limits, the free-scan allowance, the paywall, or authentication.",
          "Using the service to build or operate a competing scanner, or reselling access without a written agreement.",
          "Denial-of-service attempts, stress tests, or any activity that degrades the service for others.",
          "Uploading illegal content, or personal data you are not permitted to process.",
          "Using scans to harass, extort, or gain unauthorised access to any system.",
        ],
      },
      {
        heading: "Live URL scanning rules",
        paragraphs: [
          "Only public HTTP(S) targets are supported. Do not point the scanner at internal addresses, metadata services, or hosts that resolve to private networks. Do not use it to test infrastructure you do not control, and do not attempt to chain findings from a Scrut scan into an actual intrusion.",
        ],
      },
      {
        heading: "Security research on Scrut itself",
        paragraphs: [
          "Testing our own platform is welcome within the boundaries of the Security Disclosure Policy. Report findings to us privately; do not access other customers' data, disrupt the service, or publish before we have had a chance to fix the issue.",
        ],
      },
      {
        heading: "Enforcement",
        paragraphs: [
          "We may rate-limit, suspend or terminate accounts that breach this policy, remove content, and report conduct to law enforcement where appropriate. Where the risk is urgent, we act immediately and explain afterwards. Repeated or serious breaches may result in a permanent ban.",
        ],
      },
      {
        heading: "Report abuse",
        paragraphs: [
          `If you believe Scrut is being used against you or your systems, email ${P.securityEmail} with the details. We investigate promptly.`,
        ],
      },
    ],
  },

  cookies: {
    intro: [
      "Scrut uses a small number of cookies. This page lists the categories, what each is for, and the controls available to you.",
    ],
    sections: [
      {
        heading: "What cookies are",
        paragraphs: [
          "Cookies are small files a site stores in your browser so it can recognise a session or remember a preference. Similar technologies, such as local storage, work in comparable ways; this policy covers them together.",
        ],
      },
      {
        heading: "Cookies we use",
        table: {
          head: ["Category", "Who sets it", "Purpose", "Can you block it?"],
          rows: [
            [
              "Strictly necessary",
              "Clerk (our authentication provider)",
              "Keeps you signed in, identifies your session, and protects sign-in from abuse. Without these you cannot use the dashboard.",
              "Yes, but sign-in and the dashboard will not work.",
            ],
            [
              "Security",
              "Clerk, with Cloudflare",
              "Bot and abuse challenges during sign-in and on protected requests.",
              "Yes, but sign-in may be blocked.",
            ],
            [
              "Preferences",
              "Scrut",
              "Remembers interface choices where the app stores them. Currently none beyond what the framework needs to render the page.",
              "Yes.",
            ],
            [
              "Analytics",
              "None",
              "We do not run third-party analytics or advertising cookies today.",
              "Not applicable.",
            ],
            [
              "Marketing",
              "None",
              "We do not use advertising or cross-site tracking cookies.",
              "Not applicable.",
            ],
          ],
        },
      },
      {
        heading: "Third-party cookies",
        paragraphs: [
          "Sign-in through Clerk may involve Clerk's domains; the payment step happens on Dodo Payments' hosted checkout, which is a separate site with its own cookie policy. We do not embed advertising or analytics scripts from third parties in the application.",
        ],
      },
      {
        heading: "Managing cookies",
        paragraphs: [
          "You can delete or block cookies in your browser settings. Blocking strictly necessary cookies signs you out and prevents the dashboard from loading. Because we do not set non-essential cookies, we do not show a consent banner; if that changes, we will ask for consent before setting them where the law requires it.",
          "Do Not Track and Global Privacy Control signals are honoured to the extent they apply to the cookies described above — in practice, there are no tracking cookies to disable.",
        ],
      },
      {
        heading: "Changes and contact",
        paragraphs: [
          `If we introduce analytics or other non-essential cookies, this page and the in-app notice will change first. Questions: ${P.privacyEmail}.`,
        ],
      },
    ],
  },
};
