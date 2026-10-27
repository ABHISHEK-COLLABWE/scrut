import Link from "next/link";
import Icon from "./Icon";
import { ApplicationsList } from "./ApplicationsList";

/* The dashboard's left rail, after the shadcn dashboard mock — a light
   sidebar, one green brand row, nav groups separated by small muted headers,
   and the visitor's real applications listed where the mock shows a place
   for them. Green is this frame's navigation accent (the map canvas keeps
   severity green for state, so nothing collides: navigation green here is
   chrome, data green is findings). */

const GREEN = "#5EA83C";
const GREEN_SOFT = "#ECF7DF";
const INK = "#17181C";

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
  paywallExhausted: boolean;
  freeLimit: number;
  finishedCount: number;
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
        <span className="text-[14.5px] font-semibold tracking-[-0.01em]">Secura</span>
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

        {/* Applications: the visitor's own imports, newest first. The group
            header is the toggle — collapsed shows the newest handful, and one
            click expands the full list the server baked into the page. */}
        <ApplicationsList scans={props.scans} rowClass={item} />
      </nav>

      {/* Waitlist capture lives here instead of a competing card on the
          canvas — the mock keeps the rail quiet. */}
      {props.paywallExhausted && (
        <div className="mx-3 mb-3 rounded-xl border border-[#E3E3DE] bg-white p-3">
          <p className="text-[12px] font-medium">Free scans used up</p>
          <p className="mt-1 text-[11.5px] leading-relaxed text-[#6B6B66]">
            All {props.freeLimit} of your scans are used ({props.finishedCount}{" "}
            completed).
          </p>
          <button
            type="button"
            title="Waitlist opens soon"
            className="mt-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12px] font-semibold text-white"
            style={{ background: GREEN }}
          >
            Join the waitlist
          </button>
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
