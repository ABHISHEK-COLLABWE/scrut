"use client";

import { useState } from "react";
import UpgradeButton from "./UpgradeButton";
import {
  PRO_MONTHLY_USD,
  PRO_SCANS_PER_MONTH,
  PRO_YEARLY_SAVINGS_USD,
  PRO_YEARLY_USD,
  TRIAL_DAYS,
  TRIAL_SCANS_PER_DAY,
  type BillingInterval,
} from "@/lib/pricing";

/**
 * The Pro card body.
 *
 * Client-side because the interval toggle and the price it shows have to agree
 * with the checkout the button starts. `yearlyAvailable` is decided at build
 * from the Dodo product id: with no annual product there is nothing to sell, so
 * the toggle is not rendered at all.
 */
const OPTIONS: { value: BillingInterval; label: string }[] = [
  { value: "month", label: "Monthly" },
  { value: "year", label: "Yearly" },
];

export default function ProPlanCard({
  yearlyAvailable,
  features,
}: {
  yearlyAvailable: boolean;
  features: readonly string[];
}) {
  const [interval, setInterval] = useState<BillingInterval>("month");
  const yearly = interval === "year";

  return (
    <div className="flex h-full flex-col rounded-2xl border border-[#E5E5E5] bg-white p-7 text-left">
      <div className="flex items-center justify-between gap-3">
        <p className="font-display text-[15px] font-bold text-[#0A0A0A]">Pro</p>
        {yearlyAvailable && (
          <div
            className="flex items-center gap-1 rounded-full border border-[#E5E5E5] p-0.5"
            role="group"
            aria-label="Billing interval"
          >
            {OPTIONS.map((option) => {
              const selected = option.value === interval;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setInterval(option.value)}
                  className={`rounded-full px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                    selected
                      ? "bg-[#171717] text-white"
                      : "text-[#71717A] hover:text-[#0A0A0A]"
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* The trial leads the card: sign in, use the app free for 7 days. */}
      <p className="mt-4 inline-flex w-fit items-center rounded-full bg-[#ECF7DF] px-2.5 py-1 text-[11.5px] font-semibold text-[#3E7D1F]">
        Start with a {TRIAL_DAYS}-day free trial
      </p>
      <div className="mt-3 flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="font-display text-[38px] font-extrabold leading-none tracking-[-0.03em] text-[#0A0A0A]">
          ${yearly ? PRO_YEARLY_USD : PRO_MONTHLY_USD}
        </span>
        <span className="text-[13.5px] font-medium text-[#71717A]">
          for {PRO_SCANS_PER_MONTH} scans {yearly ? "a month, billed yearly" : "a month"}
        </span>
        {yearly && (
          <span className="self-center rounded-full border border-[#E5E5E5] px-2 py-[3px] text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#3F3F46]">
            Save ${PRO_YEARLY_SAVINGS_USD}
          </span>
        )}
      </div>
      <p className="mt-2.5 text-[13.5px] leading-relaxed text-[#6B7280]">
        Sign in and use the app free for {TRIAL_DAYS} days: {TRIAL_SCANS_PER_DAY}{" "}
        scans a day — repo, file or live URL — with all AI models included.
        After the trial the app locks until you purchase Pro.
      </p>

      <ul className="mt-6 flex flex-1 flex-col gap-3">
        {features.map((feature) => (
          <li key={feature} className="flex items-start gap-2.5 text-[13.5px] leading-relaxed text-[#3F3F46]">
            <svg
              viewBox="0 0 16 16"
              width={14}
              height={14}
              aria-hidden="true"
              className="mt-[3px] shrink-0"
            >
              <path
                d="M3.5 8.5l3 3 6-7"
                fill="none"
                stroke="#0A0A0A"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            {feature}
          </li>
        ))}
      </ul>

      <p className="mt-3 text-center text-[12px] text-[#71717A]">
        After the trial, Pro is billed at the price above — cancel any time.
      </p>
      <div className="mt-4">
        <UpgradeButton interval={interval} />
      </div>
    </div>
  );
}
