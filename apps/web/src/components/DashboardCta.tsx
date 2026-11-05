import Link from "next/link";
import Icon from "./Icon";

/**
 * The run's exit: the dashboard door a finished scan offers.
 *
 * One control, two homes — the last row of the rail in Split, and the canvas
 * corner in Map, where the rail is not on the page at all. Shared so the copy
 * and the green can never drift between them.
 */
export default function DashboardCta() {
  return (
    <Link href="/dashboard" className="scan-jump-done">
      See your dashboard
      <Icon name="arrow-right" size={14} aria-hidden="true" />
    </Link>
  );
}
