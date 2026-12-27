'use client';

import {
  LANDING_ON_DARK_MUTED_CLASS,
  LANDING_PANEL_DARK_CLASS,
  LANDING_WRAP_CLASS,
} from '@/components/landing/landing-chrome';
import { LandingButton, LandingBadge, LandingSection } from '@/components/landing/LandingPrimitives';
import { useLandingCopy } from '@/lib/landing/use-landing-copy';

/** Zero-cost switch for restaurants already on another system; carries the launch offer bar. */
export function LandingSwitchOffer() {
  const { switchOffer: copy, promo } = useLandingCopy();

  return (
    <LandingSection className="pt-10 sm:pt-16">
      <div className={LANDING_WRAP_CLASS}>
        <div className="overflow-hidden rounded-[22px] border border-brand-gold/50 bg-brand-card">
          <p className={`${LANDING_PANEL_DARK_CLASS} flex flex-wrap items-center gap-x-3 gap-y-1.5 px-5 py-3.5 text-base font-semibold sm:px-11 sm:text-[17px]`}>
            <LandingBadge onDark>{promo.label}</LandingBadge>
            {promo.title}
            <span className={`text-[14.5px] font-normal ${LANDING_ON_DARK_MUTED_CLASS}`}>{promo.desc}</span>
          </p>
          <div className="grid gap-6 px-5 py-7 sm:px-11 sm:py-10 lg:grid-cols-[0.8fr_1.1fr] lg:items-center lg:gap-14">
            <div>
              <p className="text-[13px] font-semibold tracking-[0.06em] text-brand-gold">{copy.kicker}</p>
              <h2 className="mt-2.5 whitespace-pre-line font-heading text-[clamp(1.75rem,3.1vw,2.35rem)] font-bold leading-[1.28] tracking-tight text-brand-text">
                {copy.title}
              </h2>
              <LandingButton href="#contact" className="mt-5">
                {copy.cta}
              </LandingButton>
              <p className="mt-3.5 text-sm text-brand-text/75">{copy.newStoreNote}</p>
            </div>
            <ol className="list-none divide-y divide-brand-border/60 p-0">
              {copy.steps.map((step, index) => (
                <li key={step.title} className="grid grid-cols-[36px_1fr] gap-4 py-4">
                  <span className="grid h-9 w-9 place-items-center rounded-full border border-brand-gold/50 font-heading font-bold text-brand-gold">
                    {index + 1}
                  </span>
                  <div>
                    <h3 className="font-heading text-lg font-bold leading-snug text-brand-text">{step.title}</h3>
                    <p className="mt-1 text-[15px] leading-relaxed text-brand-text/75">{step.desc}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </LandingSection>
  );
}
