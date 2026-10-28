import type { Metadata } from "next";
import JsonLd from "@/components/JsonLd";
import DemoScan from "./DemoScan";
import {
  OG_IMAGE,
  breadcrumbNode,
  graph,
  webPageNode,
} from "@/lib/seo";

const TITLE = "Live scan report — Secura";
const DESCRIPTION =
  "See exactly what Secura returns: every finding, the evidence behind it, and a fix prompt you can paste into your codebase.";

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: "/scan/demo" },
  openGraph: {
    type: "website",
    siteName: "Secura",
    locale: "en_US",
    title: TITLE,
    description: DESCRIPTION,
    url: "/scan/demo",
    images: [OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: TITLE,
    description: DESCRIPTION,
    images: [OG_IMAGE.url],
  },
};

const DEMO_GRAPH = graph(
  webPageNode({
    path: "/scan/demo",
    name: TITLE,
    description: DESCRIPTION,
    aboutApplication: true,
  }),
  breadcrumbNode([
    { name: "Home", path: "/" },
    { name: "Live demo", path: "/scan/demo" },
  ])
);

export default function DemoPage() {
  // No chrome here: the replay draws the same reference shell a real scan does
  // while it runs, and the report brings the app chrome back when it finishes.
  return (
    <main className="min-h-[100dvh]">
      <JsonLd data={DEMO_GRAPH} />
      {/* The replay is visual; this heading gives the page one crawlable,
          screen-reader-visible statement of what it is. */}
      <h1 className="sr-only">
        Live Secura scan report — findings, evidence and fixes
      </h1>
      <DemoScan />
    </main>
  );
}
