'use client';

import { LANDING_BLOCK_CLASS, LANDING_WRAP_CLASS } from '@/components/landing/landing-chrome';
import { LandingFlowScene } from '@/components/landing/LandingFlowScene';
import { LandingSection, LandingSectionHeader } from '@/components/landing/LandingPrimitives';
import { useLandingCopy } from '@/lib/landing/use-landing-copy';

export function LandingFlow() {
  const copy = useLandingCopy().flow;

  return (
    <LandingSection id="flow" className={`${LANDING_BLOCK_CLASS} border-y border-brand-border/50 bg-brand-card/60`}>
      <div className={LANDING_WRAP_CLASS}>
        <LandingSectionHeader kicker={copy.kicker} title={copy.title} subtitle={copy.subtitle} />
        <ol className="relative grid list-none gap-x-5 gap-y-8 p-0 md:grid-cols-2 lg:grid-cols-4 lg:gap-0 lg:before:absolute lg:before:left-[8%] lg:before:right-[8%] lg:before:top-[27px] lg:before:h-px lg:before:bg-[repeating-linear-gradient(90deg,rgb(var(--color-brand-border))_0_6px,transparent_6px_12px)] lg:before:content-['']">
          {copy.steps.map((step, index) => (
            <li key={step.title} className="relative min-h-14 pl-[70px] lg:px-[18px] lg:pl-[18px]">
              <span className="absolute left-0 top-0 z-[1] grid h-[54px] w-[54px] place-items-center rounded-full border border-brand-border/70 bg-brand-bg font-heading text-lg font-bold text-brand-gold lg:static">
                {index + 1}
              </span>
              <LandingFlowScene step={index} />
              <h3 className="mt-3.5 font-heading text-[17px] font-bold text-brand-text lg:mt-5">{step.title}</h3>
              <p className="mt-1.5 text-[14.5px] leading-relaxed text-brand-text-muted">{step.desc}</p>
            </li>
          ))}
        </ol>
      </div>
    </LandingSection>
  );
}
