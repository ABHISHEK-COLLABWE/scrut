import type { Metadata } from "next";
import JsonLd from "@/components/JsonLd";
import DemoScan from "./DemoScan";
import {
  breadcrumbNode,
  graph,
  pageMetadata,
  webPageNode,
} from "@/lib/seo";

const TITLE = "Live scan report — RepoRadar";
const DESCRIPTION =
  "See exactly what RepoRadar returns: every finding, the evidence behind it, and a fix prompt you can paste into your codebase.";

export const metadata: Metadata = pageMetadata({
  path: "/scan/demo",
  title: TITLE,
  description: DESCRIPTION,
});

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
        Live RepoRadar scan report — findings, evidence and fixes
      </h1>
      <DemoScan />
    </main>
  );
}
