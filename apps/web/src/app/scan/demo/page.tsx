import DemoScan from "./DemoScan";

export const dynamic = "force-dynamic";

export default function DemoPage() {
  // No chrome here: the replay draws the same reference shell a real scan does
  // while it runs, and the report brings the app chrome back when it finishes.
  return (
    <main className="min-h-[100dvh]">
      <DemoScan />
    </main>
  );
}
