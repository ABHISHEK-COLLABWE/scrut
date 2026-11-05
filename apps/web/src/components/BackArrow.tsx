"use client";

import { useRouter } from "next/navigation";
import Icon from "./Icon";

/**
 * The bar's way back.
 *
 * The scan page owns the whole viewport, and in Map view the rail is not
 * rendered at all — so the run's only other exit, the dashboard CTA, is gone
 * with it. The arrow therefore lives in the chrome above both halves, where
 * every view shows it. With no history to unwind (a report opened straight
 * into a new tab) it falls back to the dashboard instead of doing nothing.
 */
export default function BackArrow() {
  const router = useRouter();
  return (
    <button
      type="button"
      className="ref-back"
      aria-label="Back to the previous page"
      onClick={() =>
        window.history.length > 1 ? router.back() : router.push("/dashboard")
      }
    >
      <Icon name="arrow-left" size={15} />
    </button>
  );
}
