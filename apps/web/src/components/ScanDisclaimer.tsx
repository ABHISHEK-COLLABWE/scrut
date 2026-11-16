import Link from "next/link";

/** The AI caveat that rides beside a running scan: findings are leads, not
 *  proof. One component so every live surface says the same thing. */
export default function ScanDisclaimer({
  className = "",
}: {
  className?: string;
}) {
  return (
    <p className={`text-[11.5px] leading-relaxed text-[#6B6B66] ${className}`}>
      <span className="font-semibold text-[#3F3F46]">AI can be wrong.</span>{" "}
      RepoRadar&apos;s scans pair automated checks with AI analysis, so a finding
      is a lead, not proof — and no scan catches everything. Verify anything
      critical before you act.{" "}
      <Link
        href="/legal/ai-security-disclaimer"
        className="whitespace-nowrap underline underline-offset-2 transition-colors hover:text-[#0A0A0A]"
      >
        AI Security Disclaimer
      </Link>
    </p>
  );
}
