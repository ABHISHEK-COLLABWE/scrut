import Link from "next/link";
import Icon from "./Icon";
import ManageBillingButton from "./ManageBillingButton";
import { ApplicationsList } from "./ApplicationsList";
import type { BillingSummary } from "@/lib/billing";

/* The dashboard's left rail, after the shadcn dashboard mock — a light
   sidebar, one green brand row, nav groups separated by small muted headers,
   and the visitor's real applications listed where the mock shows a place
   for them. Green is this frame's navigation accent (the map canvas keeps
   severity green for state, so nothing collides: navigation green here is
   chrome, data green is findings). */

const GREEN = "#5EA83C";
const GREEN_SOFT = "#ECF7DF";
const INK = "#17181C";

/** One honest line about the subscription, from the webhook's snapshot. */
function renewalLine(billing: BillingSummary): string {
  const date = billing.renewsAt
    ? new Date(billing.renewsAt).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      })
    : null;
  if (billing.cancelled) {
    return date ? `Pro until ${date}, then back to Free.` : "Cancellation scheduled.";
  }
  return date ? `Renews ${date}.` : "10 scans a month — repo, file or live URL.";
}

/** Clerk accounts can carry no image; the fallback is a letter, not a blank. */
function initialsOf(viewer: { firstName: string | null; email: string | null }): string {
  const name = (viewer.firstName ?? "").trim();
  if (name) {
    return name
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]!.toUpperCase())
      .join("");
  }
  return (viewer.email ?? "?").slice(0, 1).toUpperCase();
}

export function DashboardSidebar(props: {
  scans: Array<{
    id: string;
    name: string;
    status: string;
    riskScore: number | null;
  }>;
  /** The signed-in account, from Clerk. Null only on the fixture preview. */
  viewer: {
    firstName: string | null;
    email: string | null;
    imageUrl: string | null;
  } | null;
  /**
   * The scan allowance for the rail's plan notice. Null on the fixture
   * preview, which has no account and no plan to describe.
   */
  allowance: {
    left: number;
    limit: number;
    used: number;
    exhausted: boolean;
    isPro: boolean;
    trialActive?: boolean;
    trialEndsAt?: number | null;
    paywallEnabled: boolean;
  } | null;
  /** The account's Dodo subscription state; null on the fixture preview. */
  billing: BillingSummary | null;
  /** Off on the fixture preview: its scans are not real rows to delete. */
  canDelete?: boolean;
}) {
  const item =
    "flex items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-[13px] text-[#4B4B47] transition-colors hover:bg-[#ECECE8] hover:text-[#18181B]";
  const active =
    "flex items-center gap-2.5 rounded-lg bg-white px-2.5 py-[7px] text-[13px] font-medium text-[#18181B] shadow-[0_1px_2px_rgba(20,20,15,0.06)]";

  return (
    <aside className="hidden w-[248px] shrink-0 flex-col border-r border-[#E7E7E3] bg-[#F5F5F2] lg:flex lg:min-h-screen">
      {/* Brand row */}
      <div className="flex items-center gap-2 px-5 pt-5 pb-4">
        <span
          className="grid h-6 w-6 place-items-center rounded-md text-white"
          style={{ background: GREEN }}
        >
          <Icon name="shield-check" size={14} />
        </span>
        <span className="text-[14.5px] font-semibold tracking-[-0.01em]">Scrut</span>
      </div>

      <nav className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-3 pb-4">
        {/* The rail carries only what resolves — real routes, real anchors.
            An item that points nowhere is a promise the product breaks on
            click: Team & Roles pointed at the pre-sign-in era, and the
            assessment stubs duplicated Scan History's jump. */}
        <Link href="/" className={item}>
          <Icon name="home" size={14} /> Home
        </Link>
        <Link href="/dashboard" className={active} aria-current="page">
          <Icon name="activity" size={14} /> Risk Overview
        </Link>
        <Link href="#findings" className={item}>
          <Icon name="clock" size={14} /> Scan History
        </Link>
        {props.allowance?.isPro && (
          <Link href="/dashboard/continuous" className={item}>
            <Icon name="shield-check" size={14} /> Continuous scanning
          </Link>
        )}

        {/* Applications: the visitor's own imports, newest first. The group
            header is the toggle — collapsed shows the newest handful, and one
            click expands the full list the server baked into the page. */}
        <ApplicationsList scans={props.scans} rowClass={item} canDelete={props.canDelete} />
      </nav>

      {/* The subscriber's card: what they pay for, when it renews, and the
          door to Dodo's portal. The portal is only offered once the webhook
          has linked a Dodo customer — before the first checkout there is
          nothing to manage. */}
      {props.billing?.isPro && (
        <div className="mx-3 mb-3 rounded-xl border border-[#E3E3DE] bg-white p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[12px] font-medium">Pro plan</p>
            <span
              className="rounded-full px-1.5 py-[1px] text-[10px] font-bold tracking-[0.08em]"
              style={{ background: GREEN_SOFT, color: "#3E7D1F" }}
            >
              PRO
            </span>
          </div>
          <p className="mt-1 text-[11.5px] leading-relaxed text-[#6B6B66]">
            {renewalLine(props.billing)}
          </p>
          {props.billing.canManage && <ManageBillingButton />}
        </div>
      )}

      {/* The plan notice. A trial account sees what is left today and when
          the 7-day trial ends; an account whose trial has ended is told
          scanning is locked until Pro is purchased and pointed at the free
          demo; a Pro account only sees the card once this month's scans are
          used. Upgrade lands on the landing's pricing section. */}
      {props.allowance &&
        props.allowance.paywallEnabled &&
        !props.allowance.isPro &&
        props.allowance.trialActive && (
          <div className="mx-3 mb-3 rounded-xl border border-[#E3E3DE] bg-white p-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[12px] font-medium">Free trial</p>
              <span
                className="rounded-full px-1.5 py-[1px] text-[10px] font-bold tracking-[0.08em]"
                style={{ background: GREEN_SOFT, color: "#3E7D1F" }}
              >
                TRIAL
              </span>
            </div>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[#6B6B66]">
              {props.allowance.left} of {props.allowance.limit} scans left today
              — repo, file or live URL. All AI models are included.
              {props.allowance.trialEndsAt
                ? ` Trial ends ${new Date(props.allowance.trialEndsAt).toLocaleDateString(
                    "en-US",
                    { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }
                  )}.`
                : ""}
            </p>
            <Link
              href="/#pricing"
              className="mt-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold text-white"
              style={{ background: GREEN }}
            >
              Start your trial
            </Link>
          </div>
        )}
      {props.allowance &&
        props.allowance.paywallEnabled &&
        !props.allowance.isPro &&
        !props.allowance.trialActive && (
          <div className="mx-3 mb-3 rounded-xl border border-[#E3E3DE] bg-white p-3">
            <p className="text-[12px] font-medium">Scanning is locked</p>
            <p className="mt-1 text-[11.5px] leading-relaxed text-[#6B6B66]">
              Your free trial has ended. Purchase Pro to start scanning again —
              repo, file and live URL scans are included. The live demo is free.
            </p>
            <Link
              href="/#pricing"
              className="mt-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold text-white"
              style={{ background: GREEN }}
            >
              Purchase Pro
            </Link>
          </div>
        )}
      {props.allowance && props.allowance.paywallEnabled && props.allowance.isPro && props.allowance.exhausted && (
        <div className="mx-3 mb-3 rounded-xl border border-[#E3E3DE] bg-white p-3">
          <p className="text-[12px] font-medium">This month&apos;s scans are used</p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-[#6B6B66]">
            Pro includes {props.allowance.limit} scans a month — repo, file or
            live URL. The allowance resets on the 1st (UTC).
          </p>
        </div>
      )}

      {/* The rail's floor: the site-standard account spot — avatar, who you
          are, and the entry actions. The rail stretches with the page (a
          min-height, not a fixed viewport height), so this floor sits at the
          true bottom of the column — in the app and in the landing capture.
          Clerk owns the session, so a signed-in visitor sees their own name
          and avatar; the sign-in prompt is only the signed-out fallback. */}
      <div className="border-t border-[#E7E7E3] px-3 pb-4 pt-3">
        {props.viewer ? (
          <div className="flex items-center gap-2.5 px-1.5">
            <span
              className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full border border-[#E3E3DE] bg-white text-[11px] font-semibold text-[#4B4B47]"
              aria-hidden="true"
            >
              {props.viewer.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={props.viewer.imageUrl}
                  alt=""
                  className="h-full w-full object-cover"
                />
              ) : (
                initialsOf(props.viewer)
              )}
            </span>
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate text-[12.5px] font-medium text-[#18181B]">
                {props.viewer.firstName ?? "Your account"}
              </span>
              {props.viewer.email && (
                <span className="truncate text-[10.5px] text-[#8A8A83]">
                  {props.viewer.email}
                </span>
              )}
            </span>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2.5 px-1.5">
              <span
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-[#E3E3DE] bg-white text-[#6B6B66]"
                aria-hidden="true"
              >
                <Icon name="user" size={15} />
              </span>
              <span className="flex min-w-0 flex-col leading-tight">
                <span className="truncate text-[12.5px] font-medium text-[#18181B]">Guest</span>
                <span className="text-[10.5px] text-[#8A8A83]">not signed in</span>
              </span>
            </div>
            <div className="mt-2.5 flex gap-2">
              <Link
                href="/sign-in"
                className="flex-1 rounded-lg border border-[#E3E3DE] bg-white px-2 py-[7px] text-center text-[12px] font-medium text-[#4B4B47] transition-colors hover:border-[#C9C9C3] hover:text-[#18181B]"
              >
                Sign in
              </Link>
              <Link
                href="/sign-up"
                className="flex-1 rounded-lg px-2 py-[7px] text-center text-[12px] font-semibold text-white transition-opacity hover:opacity-90"
                style={{ background: INK }}
              >
                Sign up
              </Link>
            </div>
          </>
        )}
      </div>
    </aside>
  );
}

/** Sidebar green, shared by the header action + KPI chips. */
export { GREEN, GREEN_SOFT };
