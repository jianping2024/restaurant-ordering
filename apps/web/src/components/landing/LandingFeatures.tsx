'use client';

import {
  LANDING_BLOCK_CLASS,
  LANDING_ON_DARK_ACCENT_CLASS,
  LANDING_ON_DARK_MUTED_CLASS,
  LANDING_PANEL_DARK_CLASS,
  LANDING_WRAP_CLASS,
} from '@/components/landing/landing-chrome';
import { LandingBadge, LandingSection, LandingSectionHeader } from '@/components/landing/LandingPrimitives';
import { useLandingCopy } from '@/lib/landing/use-landing-copy';

const CELL_CLASS = 'flex flex-col rounded-[18px] border p-6 sm:p-7';
const CELL_LIGHT_CLASS = `${CELL_CLASS} border-brand-border/60 bg-brand-card text-brand-text`;
const CELL_DARK_CLASS = `${CELL_CLASS} border-[#16222b] ${LANDING_PANEL_DARK_CLASS}`;
const TAG_CLASS = 'flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] font-semibold tracking-[0.06em]';
const BIG_TITLE_CLASS = 'mt-2.5 whitespace-pre-line font-heading text-[22px] font-bold leading-snug sm:text-[25px]';
const DESC_CLASS = 'mt-2.5 text-[15px] leading-relaxed';
const NOTE_CLASS = 'mt-auto pt-[18px] text-[12.5px] leading-normal';

/** Demo chain day: store rows add up to the total. */
const DEMO_TOTAL = { revenue: '€4,845', guests: '243', tables: '81', average: '€19.9' } as const;
const DEMO_STORES = [
  { name: 'A', revenue: '€2,180', share: 45, guests: 108, tables: 36 },
  { name: 'B', revenue: '€1,640', share: 34, guests: 82, tables: 27 },
  { name: 'C', revenue: '€1,025', share: 21, guests: 53, tables: 18 },
] as const;

const BOOKING_ACTION_CLASS = [
  'border border-brand-text/60 text-brand-text',
  'bg-brand-gold text-brand-on-gold',
  'bg-emerald-700 text-white',
] as const;

/** Store figures as shown in the mini program; one fixed light palette on the dark card. */
function WechatStorePanel() {
  const { demoNote, features } = useLandingCopy();
  const { panel } = features.wechat;
  const stats = [
    { label: panel.guests, value: DEMO_TOTAL.guests },
    { label: panel.tables, value: DEMO_TOTAL.tables },
    { label: panel.average, value: DEMO_TOTAL.average },
  ];

  return (
    <div className="mt-[22px] rounded-[14px] bg-[#f7f4ee] px-[18px] py-4 text-[#1a1612]">
      <p className="flex items-center justify-between gap-3 text-[15px] font-bold">
        {panel.title}
        <span className="text-xs font-normal text-[#6f675b]">{demoNote}</span>
      </p>
      <p className="text-xs text-[#6f675b]">{panel.scope}</p>
      <p className="font-heading text-[32px] font-bold leading-tight text-[#8b6530]">{DEMO_TOTAL.revenue}</p>
      <dl className="mb-2.5 mt-1.5 grid grid-cols-3">
        {stats.map((stat) => (
          <div key={stat.label}>
            <dt className="text-xs text-[#6f675b]">{stat.label}</dt>
            <dd className="text-[17px] font-bold">{stat.value}</dd>
          </div>
        ))}
      </dl>
      <ol className="list-none p-0">
        {DEMO_STORES.map((store, index) => (
          <li key={store.name} className="border-t border-[#e2dccf] pb-[7px] pt-[9px]">
            <p className="flex gap-[9px] text-sm">
              <b className="font-bold text-[#8b6530]">{index + 1}</b>
              {panel.store} {store.name}
              <b className="ml-auto font-bold">{store.revenue}</b>
            </p>
            <div aria-hidden className="mb-1 mt-1.5 h-[5px] rounded-full bg-[#e7e1d5]">
              <div className="h-full rounded-full bg-[#b98a45]" style={{ width: `${store.share}%` }} />
            </div>
            <p className="text-xs text-[#6f675b]">
              {panel.storeLine
                .replace('{share}', String(store.share))
                .replace('{guests}', String(store.guests))
                .replace('{tables}', String(store.tables))}
            </p>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function LandingFeatures() {
  const copy = useLandingCopy().features;
  const { wechat, booking } = copy;

  return (
    <LandingSection id="features" className={LANDING_BLOCK_CLASS}>
      <div className={LANDING_WRAP_CLASS}>
        <LandingSectionHeader kicker={copy.kicker} title={copy.title} subtitle={copy.subtitle} />
        <div className="grid gap-[18px] md:grid-cols-2 lg:grid-cols-6">
          <article className={`${CELL_DARK_CLASS} lg:col-span-3`}>
            <p className={`${TAG_CLASS} ${LANDING_ON_DARK_ACCENT_CLASS}`}>
              {wechat.tag}
              <LandingBadge onDark>{copy.newBadge}</LandingBadge>
            </p>
            <h3 className={`${BIG_TITLE_CLASS} text-white`}>{wechat.title}</h3>
            <p className={`${DESC_CLASS} ${LANDING_ON_DARK_MUTED_CLASS}`}>{wechat.desc}</p>
            <WechatStorePanel />
            <p className={`${NOTE_CLASS} ${LANDING_ON_DARK_MUTED_CLASS}`}>{wechat.note}</p>
          </article>
          <article className={`${CELL_LIGHT_CLASS} lg:col-span-3`}>
            <p className={`${TAG_CLASS} text-brand-gold`}>
              {booking.tag}
              <LandingBadge>{copy.newBadge}</LandingBadge>
            </p>
            <h3 className={BIG_TITLE_CLASS}>{booking.title}</h3>
            <p className={`${DESC_CLASS} text-brand-text/75`}>{booking.desc}</p>
            <ol className="mt-[22px] grid flex-1 list-none auto-rows-fr gap-3 p-0">
              {booking.steps.map((step, index) => (
                <li key={step.lead} className="grid grid-cols-[34px_1fr] items-center gap-3">
                  <span className="grid h-[34px] w-[34px] place-items-center rounded-full border border-brand-gold/50 text-[15px] font-bold text-brand-gold">
                    {index + 1}
                  </span>
                  <div className="flex h-full items-center justify-between gap-3 rounded-xl bg-brand-bg px-4 py-3">
                    <div className="min-w-0">
                      <p className="text-[12.5px] text-brand-text/75">{step.lead}</p>
                      <p className="font-semibold leading-snug">{step.title}</p>
                      <p className="text-[12.5px] text-brand-text/75">{step.hint}</p>
                    </div>
                    <span aria-hidden className={`shrink-0 rounded-full px-3.5 py-1.5 text-[13px] font-semibold ${BOOKING_ACTION_CLASS[index]}`}>
                      {step.action}
                    </span>
                  </div>
                </li>
              ))}
            </ol>
            <p className={`${NOTE_CLASS} text-brand-text/75`}>{booking.note}</p>
          </article>
          {copy.cards.map((card) => (
            <article key={card.tag} className={`${CELL_LIGHT_CLASS} lg:col-span-2`}>
              <p className={`${TAG_CLASS} text-brand-gold`}>{card.tag}</p>
              <h3 className="mt-2.5 font-heading text-[21px] font-bold leading-snug">{card.title}</h3>
              <p className={`${DESC_CLASS} text-brand-text/75`}>{card.desc}</p>
              <ul className="mt-auto flex list-none flex-wrap gap-[7px] p-0 pt-5">
                {card.chips.map((chip, index) => (
                  <li
                    key={chip}
                    className={`rounded-full border px-3 py-1 text-[13px] font-semibold ${index === card.activeChip ? 'border-brand-gold bg-brand-gold text-brand-on-gold' : 'border-brand-border/80'}`}
                  >
                    {chip}
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </div>
    </LandingSection>
  );
}
