import Nav from "@/components/Nav";
import NewScanForm from "./NewScanForm";

export const dynamic = "force-dynamic";

export default function NewScanPage() {
  return (
    <main className="min-h-screen">
      <Nav />
      <div className="mx-auto max-w-[1180px] space-y-3 px-4 py-5">
        <div className="stage-in" style={{ "--stage-i": 0 } as React.CSSProperties}>
          <h1 className="font-display text-[27px] font-bold leading-tight tracking-[-0.01em]">
            Scan a project
          </h1>
          <p className="mt-0.5 max-w-lg text-[13.5px] text-mist">
            Zip your project, drop it in, get a ranked report — about 30 seconds,
            no account needed.
          </p>
        </div>
        <div className="stage-in" style={{ "--stage-i": 1 } as React.CSSProperties}>
          <NewScanForm />
        </div>
      </div>
    </main>
  );
}
