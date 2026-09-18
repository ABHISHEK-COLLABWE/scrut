import Nav from "@/components/Nav";
import DemoScan from "./DemoScan";

export const dynamic = "force-dynamic";

export default function DemoPage() {
  return (
    <main className="min-h-screen">
      <Nav />
      <div className="mx-auto max-w-[1180px] px-4 py-5">
        <p className="mb-3 font-mono text-[11px] text-mist">
          demo scan · a deliberately vulnerable sample app, scanned live
        </p>
        <DemoScan />
      </div>
    </main>
  );
}
