"use client";

import { useState } from "react";
import Reveal from "@/components/landing/Reveal";
import BetaPass from "@/components/waitlist/BetaPass";
import WaitlistForm from "@/components/waitlist/WaitlistForm";

/**
 * The whole page above the fold: the claim, the email field, and the pass.
 * They share one client component because the pass is the feedback — the
 * stub flips from the next number in line to the visitor's own the moment the
 * form succeeds.
 */
export default function WaitlistHero({ next }: { next: number }) {
  const [joined, setJoined] = useState(false);
  const [position, setPosition] = useState<number | null>(null);

  return (
    <section className="relative flex flex-1 items-center overflow-hidden px-6 py-10 md:py-14">
      <div className="lf-grid-bg" aria-hidden="true" />

      <div className="relative mx-auto grid w-full max-w-6xl items-center gap-12 lg:grid-cols-[1.02fr_0.98fr] lg:gap-14">
        <div>
          <Reveal>
            <p className="font-mono text-[10.5px] uppercase tracking-[0.2em] text-[#A1A1AA]">
              Early access · product updates
            </p>
          </Reveal>

          <Reveal delay={70}>
            <h1 className="mt-4 font-display text-[clamp(40px,4.6vw,58px)] font-extrabold leading-[1.03] tracking-[-0.035em] text-[#0A0A0A]">
              Ship fast.
              <br />
              <span className="text-[#8A8A83]">Don’t ship secrets.</span>
            </h1>
          </Reveal>

          <Reveal delay={140}>
            <p className="mt-5 max-w-[500px] text-[16px] leading-relaxed text-[#6B7280]">
              Orpe attacks the app you just built and returns the leaked keys,
              auth holes and injection bugs an attacker would find first — each
              with a fix.
            </p>
          </Reveal>

          <Reveal delay={210}>
            <WaitlistForm
              source="waitlist"
              id="join"
              className="mt-8 max-w-[520px]"
              onJoined={(place) => {
                setJoined(true);
                setPosition(place);
              }}
            />
          </Reveal>
        </div>

        <Reveal delay={140} className="lg:pl-2">
          <BetaPass next={next} joined={joined} position={position} />
        </Reveal>
      </div>
    </section>
  );
}
