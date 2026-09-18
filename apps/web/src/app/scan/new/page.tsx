import Nav from "@/components/Nav";
import NewScanForm from "./NewScanForm";

export const dynamic = "force-dynamic";

export default function NewScanPage() {
  return (
    <main className="min-h-screen">
      <Nav />
      <div className="mx-auto max-w-[1180px] space-y-3 px-4 py-5">
        <div>
          <h1 className="font-display text-[22px] font-semibold leading-tight">Scan a project</h1>
          <p className="mt-0.5 font-mono text-[11px] text-mist">
            zip your project, drop it in, get a ranked report
          </p>
        </div>
        <NewScanForm />
      </div>
    </main>
  );
}
