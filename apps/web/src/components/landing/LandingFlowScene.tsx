'use client';

import type { ReactNode } from 'react';
import { LANDING_DEMO_DISHES } from '@/lib/landing/demo-dishes';
import { useLandingCopy } from '@/lib/landing/use-landing-copy';

/** One demo table (A3, 4 guests) followed through all four steps. */
const HEADCOUNT = [4, 0] as const;
const ORDER_QTY = ['2', '1', '+'] as const;
/** Demo dishes cooked at the hot station (beef, greens). */
const HOT_DISH_INDEXES = [1, 2] as const;
const BILL_TOTAL = '€ 86.40';
const BILL_SHARES = [
  { amount: '€ 18.50', paid: true },
  { amount: '€ 24.30', paid: true },
  { amount: '€ 21.80', paid: false },
  { amount: '€ 21.80', paid: false },
] as const;

const PANEL_CLASS =
  'absolute left-1/2 top-[18px] w-[206px] -translate-x-1/2 rounded-xl bg-brand-card px-[13px] py-3 shadow-[0_14px_30px_-12px_rgba(22,34,43,0.45)]';

function SceneHeader({ title, note }: { title: string; note: string }) {
  return (
    <p className="mb-2 flex items-center justify-between gap-2 text-[13px]">
      <b className="truncate font-bold">{title}</b>
      <span className="shrink-0 text-[10.5px] font-semibold text-brand-gold">{note}</span>
    </p>
  );
}

function ModeTabs({ labels, active }: { labels: readonly string[]; active: number }) {
  return (
    <div className="my-[7px] flex gap-[3px] rounded-lg bg-brand-border/40 p-[3px] text-[11px]">
      {labels.map((label, index) => (
        <span
          key={label}
          className={`min-w-0 flex-1 truncate rounded-md py-[3px] text-center ${index === active ? 'bg-[#16222b] font-semibold text-white' : ''}`}
        >
          {label}
        </span>
      ))}
    </div>
  );
}

function OpenTableScene() {
  const { hero, flow } = useLandingCopy();
  const { table, open } = flow.scenes;
  const { adults, children } = hero.stage.analytics;

  return (
    <div className={PANEL_CLASS}>
      <SceneHeader title={table} note={open.status} />
      {[adults, children].map((label, index) => (
        <div key={label} className="grid grid-cols-[1fr_24px_26px_24px] items-center py-1 text-center">
          <span className="text-left">{label}</span>
          <span className="grid h-6 place-items-center rounded-full border border-brand-border text-sm">−</span>
          <b className="text-sm font-bold">{HEADCOUNT[index]}</b>
          <span className="grid h-6 place-items-center rounded-full bg-brand-gold text-sm text-brand-on-gold">+</span>
        </div>
      ))}
      <ModeTabs labels={open.modes} active={0} />
      <p className="mt-[9px] rounded-lg bg-brand-gold py-[7px] text-center font-semibold text-brand-on-gold">{open.confirm}</p>
    </div>
  );
}

function GuestOrderScene() {
  const { hero, flow } = useLandingCopy();

  return (
    <div className="absolute left-1/2 top-4 h-[250px] w-[180px] -translate-x-1/2 rounded-[22px] border-[5px] border-[#0f161b] bg-brand-card px-2.5 py-[11px] shadow-[0_14px_30px_-12px_rgba(22,34,43,0.45)]">
      <SceneHeader title={flow.scenes.table} note="PT · EN · 中文" />
      {hero.stage.phone.dishes.map((dish, index) => {
        const art = LANDING_DEMO_DISHES[index]!;
        return (
          <div key={dish.name} className="grid grid-cols-[38px_1fr_22px] items-center gap-2 py-[5px]">
            <span className={`grid h-[38px] place-items-center rounded-[9px] bg-gradient-to-br text-[21px] ${art.tile}`}>{art.emoji}</span>
            <span className="min-w-0">
              <span className="block font-semibold leading-tight">{dish.name}</span>
              <span className="block text-[11px] font-medium text-brand-gold">{art.price}</span>
            </span>
            <span className="grid h-[22px] place-items-center rounded-full bg-brand-gold text-[11.5px] font-bold text-brand-on-gold">
              {ORDER_QTY[index]}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Kitchen screen and paper ticket keep one fixed palette in both themes, like the real devices. */
function KitchenScene() {
  const { hero, flow } = useLandingCopy();
  const { table, kitchen } = flow.scenes;
  const lines = HOT_DISH_INDEXES.map((index) => `${hero.stage.phone.dishes[index].name} ×1`);
  const tickets = [
    { table: 'A3', lines, active: true },
    { table: 'B6', lines: kitchen.otherDishes.map((name) => `${name} ×1`), active: false },
  ];

  return (
    <>
      <div className="absolute inset-x-3.5 top-3.5 min-h-[138px] rounded-[10px] border-4 border-[#0d1418] bg-[#1b2a34] px-[9px] py-2 text-white shadow-[0_14px_30px_-12px_rgba(22,34,43,0.55)]">
        <p className="mb-1.5 flex justify-between gap-2 text-xs">
          <b className="font-bold">{kitchen.station}</b>
          <span className="text-[10.5px] font-semibold text-[#e0bd84]">{kitchen.pending}</span>
        </p>
        <div className="grid grid-cols-2 items-start gap-[7px]">
          {tickets.map((ticket) => (
            <div key={ticket.table} className="min-w-0 rounded-[7px] bg-[#fbf8f1] px-[7px] py-1.5 text-[10.5px] text-[#1b1712]">
              <b className="text-[13px] font-bold">{ticket.table}</b>
              {ticket.lines.map((line) => (
                <span key={line} className="block leading-tight">{line}</span>
              ))}
              <span className={`mt-1 block rounded-[5px] py-0.5 text-center font-semibold ${ticket.active ? 'bg-emerald-700 text-white' : 'bg-[#e6decf]'}`}>
                {kitchen.prepare}
              </span>
            </div>
          ))}
        </div>
      </div>
      <div className="absolute bottom-0 right-5 h-[66px] w-[164px]">
        <div className="h-3.5 rounded-[5px] bg-[#0f161b] shadow-[0_3px_8px_rgba(0,0,0,0.35)]" />
        <div className="absolute inset-x-2 bottom-0 top-[9px] bg-white px-2 py-1.5 text-[10.5px] leading-tight text-[#1b1712]">
          <b className="block truncate font-bold">{table}</b>
          {lines.map((line) => (
            <span key={line} className="block truncate">{line}</span>
          ))}
        </div>
      </div>
    </>
  );
}

function CheckoutScene() {
  const { table, bill } = useLandingCopy().flow.scenes;

  return (
    <div className={PANEL_CLASS}>
      <SceneHeader title={`${table} · ${bill.guests}`} note={BILL_TOTAL} />
      <ModeTabs labels={bill.modes} active={2} />
      {BILL_SHARES.map((share, index) => (
        <div key={index} className="grid grid-cols-[1fr_auto_42px] items-center gap-2 border-t border-brand-border/50 py-[5px]">
          <span className="truncate">{bill.guest} {index + 1}</span>
          <b className="font-bold">{share.amount}</b>
          <span
            className={`rounded-full py-px text-center text-[10.5px] font-semibold ${share.paid ? 'bg-emerald-600/15 text-emerald-700 dark:text-emerald-400' : 'bg-brand-gold/15 text-brand-gold'}`}
          >
            {share.paid ? bill.paid : bill.unpaid}
          </span>
        </div>
      ))}
    </div>
  );
}

const SCENES: readonly (() => ReactNode)[] = [OpenTableScene, GuestOrderScene, KitchenScene, CheckoutScene];

/** Drawn demo screen for one flow step; decorative, the step text carries the meaning. */
export function LandingFlowScene({ step }: { step: number }) {
  const { demoNote } = useLandingCopy();
  const Scene = SCENES[step]!;

  return (
    <div aria-hidden className="max-w-[300px] lg:mt-5">
      <div className="relative h-[236px] overflow-hidden rounded-2xl border border-brand-border/60 bg-brand-gold/20 text-xs text-brand-text">
        <Scene />
      </div>
      <p className="mt-1 text-right text-[11px] text-brand-text-muted">{demoNote}</p>
    </div>
  );
}
