import type { Metadata } from "next";
import Link from "next/link";
import { auth } from "@clerk/nextjs/server";
import { isProUser, getOwnerId } from "@/lib/auth";
import { SITE_URL } from "@/lib/seo";
import CiTokens from "@/components/CiTokens";

export const metadata: Metadata = {
  title: "Continuous scanning — Scrut",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function ContinuousScanningPage() {
  await auth.protect();
  const ownerId = await getOwnerId();
  const isPro = ownerId ? await isProUser(ownerId) : false;

  return (
    <main className="min-h-screen bg-[#FAFAF7] px-6 py-10">
      <div className="mx-auto w-full max-w-[720px]">
        <Link
          href="/dashboard"
          className="text-[12.5px] font-medium text-[#6B6B66] transition-colors hover:text-[#18181B]"
        >
          ← Back to dashboard
        </Link>

        <h1 className="mt-4 font-display text-[30px] font-semibold tracking-[-0.03em]">
          Continuous scanning
        </h1>
        <p className="mt-2 max-w-[62ch] text-[14px] leading-relaxed text-[#4B5563]">
          Run a scan on every pull request with a CI token. Same pipeline, same
          report, same monthly allowance — the check fails on a failed run or on
          any critical or high finding.
        </p>

        {!isPro && (
          <div className="mt-5 rounded-xl border border-[#E3E3DE] bg-white p-4">
            <p className="text-[13px] font-medium">CI tokens are a Pro feature</p>
            <p className="mt-1 text-[12.5px] leading-relaxed text-[#6B6B66]">
              A token spends the same monthly allowance as the dashboard, so an
              unpaid account cannot mint one yet.
            </p>
            <Link
              href="/#pricing"
              className="mt-3 inline-flex rounded-lg bg-[#17181C] px-3 py-1.5 text-[12px] font-semibold text-white"
            >
              See Pro
            </Link>
          </div>
        )}

        <div className="mt-6">
          <CiTokens origin={SITE_URL} />
        </div>
      </div>
    </main>
  );
}
