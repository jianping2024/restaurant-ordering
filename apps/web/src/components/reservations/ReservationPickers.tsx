'use client';

import { Fragment, useEffect, useRef } from 'react';
import { CustomerMenuBottomSheet } from '@/components/menu/CustomerMenuBottomSheet';
import { Button } from '@/components/ui/Button';
import type { UILanguage } from '@/lib/i18n';
import type { ReservationMessages } from '@/lib/i18n/reservation-messages';
import { UI_LOCALE_BY_LANG } from '@/lib/i18n/messages';
import {
  mesaSelectionChipShellClass,
  mesaSelectionChipSoftClass,
  mesaSelectionChipStrongClass,
} from '@/lib/mesa-selection-chip';
import {
  RESERVATION_PARTY_MAX,
  RESERVATION_PARTY_MIN,
  reservationWeekdayKey,
} from '@/lib/reservations/reservation-rules';
import { addCalendarDays } from '@/lib/zoned-time';

type GuestMessages = ReservationMessages['guest'];

/** Sheet body width cap — the shared bottom sheet spans the wide menu shell on desktop. */
const SHEET_BODY_CLASS = 'mx-auto w-full max-w-sm';

const SLOT_CHIP_CLASS = `${mesaSelectionChipShellClass} shrink-0 px-4 py-2 text-[15px] font-semibold tabular-nums`;

export function ReservationLargePartyHint({ t }: { t: GuestMessages }) {
  return (
    <p className="mt-3 rounded-lg border border-brand-gold/30 bg-brand-gold/10 px-3 py-2 text-xs leading-relaxed text-brand-text">
      {t.largePartyHint}
    </p>
  );
}

export function ReservationPartySheet({
  open,
  onClose,
  party,
  onParty,
  largePartyHintSize,
  t,
}: {
  open: boolean;
  onClose: () => void;
  party: number;
  onParty: (n: number) => void;
  largePartyHintSize: number;
  t: GuestMessages;
}) {
  const set = (n: number) =>
    onParty(Math.min(RESERVATION_PARTY_MAX, Math.max(RESERVATION_PARTY_MIN, n)));
  return (
    <CustomerMenuBottomSheet
      open={open}
      onClose={onClose}
      title={t.party}
      footer={
        <Button type="button" size="lg" className="w-full" onClick={onClose}>
          {t.done}
        </Button>
      }
    >
      <div className={`${SHEET_BODY_CLASS} flex items-center justify-center gap-5 py-4`}>
        <Button
          type="button"
          variant="outline"
          className="h-12 w-12 rounded-full text-2xl"
          aria-label={t.decrease}
          disabled={party <= RESERVATION_PARTY_MIN}
          onClick={() => set(party - 1)}
        >
          −
        </Button>
        <input
          inputMode="numeric"
          aria-label={t.party}
          className="h-12 w-20 rounded-xl border border-brand-border bg-brand-bg text-center text-2xl font-semibold text-brand-text"
          value={String(party)}
          onChange={(event) => {
            const n = Number.parseInt(event.target.value, 10);
            if (Number.isInteger(n)) set(n);
          }}
        />
        <Button
          type="button"
          variant="outline"
          className="h-12 w-12 rounded-full text-2xl"
          aria-label={t.increase}
          disabled={party >= RESERVATION_PARTY_MAX}
          onClick={() => set(party + 1)}
        >
          +
        </Button>
      </div>
      {party >= largePartyHintSize ? <ReservationLargePartyHint t={t} /> : null}
    </CustomerMenuBottomSheet>
  );
}

function monthStart(ymd: string): string {
  return `${ymd.slice(0, 7)}-01`;
}

function addMonths(first: string, n: number): string {
  const d = new Date(Date.UTC(Number(first.slice(0, 4)), Number(first.slice(5, 7)) - 1 + n, 1));
  return d.toISOString().slice(0, 10);
}

/** Monday-first month grid: leading blanks, then every day of the month. */
function monthCells(first: string): Array<string | null> {
  const next = addMonths(first, 1);
  const cells: Array<string | null> = Array.from(
    { length: Number(reservationWeekdayKey(first)) - 1 },
    () => null,
  );
  for (let d = first; d < next; d = addCalendarDays(d, 1)) cells.push(d);
  return cells;
}

/** Mon…Sun short names (2024-01-01 is a Monday). */
function weekdayHeaders(lang: UILanguage): string[] {
  const fmt = new Intl.DateTimeFormat(UI_LOCALE_BY_LANG[lang], { weekday: 'narrow', timeZone: 'UTC' });
  return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(Date.UTC(2024, 0, 1 + i, 12))));
}

function monthTitle(lang: UILanguage, first: string): string {
  return new Intl.DateTimeFormat(UI_LOCALE_BY_LANG[lang], {
    year: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(`${first}T12:00:00Z`));
}

export function ReservationDateSheet({
  open,
  onClose,
  today,
  last,
  selected,
  isOpen,
  onPick,
  view,
  onView,
  lang,
  t,
}: {
  open: boolean;
  onClose: () => void;
  /** Store-local today / last bookable day. */
  today: string;
  last: string;
  selected: string;
  /** Has at least one bookable time. */
  isOpen: (ymd: string) => boolean;
  onPick: (ymd: string) => void;
  /** First day of the month shown. */
  view: string;
  onView: (first: string) => void;
  lang: UILanguage;
  t: GuestMessages;
}) {
  let saturday = today;
  while (reservationWeekdayKey(saturday) !== '6') saturday = addCalendarDays(saturday, 1);
  const quick = [
    { ymd: today, label: t.today },
    { ymd: addCalendarDays(today, 1), label: t.tomorrow },
    { ymd: saturday, label: t.thisSaturday },
    { ymd: addCalendarDays(saturday, 1), label: t.thisSunday },
  ].filter((q, i, all) => all.findIndex((o) => o.ymd === q.ymd) === i);

  return (
    <CustomerMenuBottomSheet open={open} onClose={onClose} title={t.pickDate}>
      <div className={SHEET_BODY_CLASS}>
      <div className="flex gap-2 overflow-x-auto pb-1">
        {quick.map((q) => (
          <button
            key={q.ymd}
            type="button"
            disabled={!isOpen(q.ymd)}
            onClick={() => onPick(q.ymd)}
            className={`${mesaSelectionChipShellClass} ${mesaSelectionChipSoftClass(q.ymd === selected)} shrink-0 px-4 py-2 text-sm font-medium disabled:opacity-40`}
          >
            {q.label}
          </button>
        ))}
      </div>
      <div className="mt-3 flex items-center justify-between">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={t.prevMonth}
          disabled={view <= monthStart(today)}
          onClick={() => onView(addMonths(view, -1))}
        >
          ‹
        </Button>
        <span className="text-base font-semibold text-brand-text">{monthTitle(lang, view)}</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={t.nextMonth}
          disabled={addMonths(view, 1) > last}
          onClick={() => onView(addMonths(view, 1))}
        >
          ›
        </Button>
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1 text-center">
        {weekdayHeaders(lang).map((label, i) => (
          <span key={i} className="py-1 text-xs text-brand-text-muted">
            {label}
          </span>
        ))}
        {monthCells(view).map((ymd, i) => {
          if (!ymd) return <span key={`blank-${i}`} />;
          const bookable = isOpen(ymd);
          const isSelected = ymd === selected;
          return (
            <button
              key={ymd}
              type="button"
              disabled={!bookable}
              onClick={() => onPick(ymd)}
              className={`relative aspect-square rounded-full text-base tabular-nums ${
                isSelected
                  ? 'bg-brand-gold font-semibold text-brand-on-gold'
                  : bookable
                    ? 'text-brand-text hover:bg-brand-gold/10'
                    : 'text-brand-text-muted/60 line-through'
              }`}
            >
              {Number(ymd.slice(8, 10))}
              {ymd === today ? (
                <span
                  aria-hidden
                  className={`absolute bottom-1.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full ${
                    isSelected ? 'bg-brand-on-gold' : 'bg-brand-gold'
                  }`}
                />
              ) : null}
            </button>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-brand-text-muted">{t.calendarLegend}</p>
      </div>
    </CustomerMenuBottomSheet>
  );
}

/** Horizontal slot chips (a thin rule between business windows); the picked one scrolls to the middle. */
export function ReservationSlotStrip({
  groups,
  selected,
  onPick,
}: {
  groups: readonly (readonly string[])[];
  selected: string | null;
  onPick: (slot: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const strip = ref.current;
    const on = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!strip || !on) return;
    strip.scrollLeft = on.offsetLeft - strip.clientWidth / 2 + on.clientWidth / 2;
  }, [selected, groups]);

  return (
    <div
      ref={ref}
      className="-mx-4 mt-3 flex snap-x items-center gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]"
      data-testid="reservation-slot-strip"
    >
      {groups.map((slots, gi) => (
        <Fragment key={slots[0] ?? gi}>
          {gi > 0 ? <span aria-hidden className="mx-1 h-6 w-px shrink-0 bg-brand-border" /> : null}
          {slots.map((slot) => (
            <button
              key={slot}
              type="button"
              aria-pressed={slot === selected}
              onClick={() => onPick(slot)}
              className={`${SLOT_CHIP_CLASS} ${mesaSelectionChipStrongClass(slot === selected)} snap-start`}
            >
              {slot}
            </button>
          ))}
        </Fragment>
      ))}
    </div>
  );
}

export function ReservationTimeSheet({
  open,
  onClose,
  title,
  groups,
  selected,
  onPick,
  t,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  groups: readonly (readonly string[])[];
  selected: string | null;
  onPick: (slot: string) => void;
  t: GuestMessages;
}) {
  return (
    <CustomerMenuBottomSheet open={open} onClose={onClose} title={title}>
      <div className={`${SHEET_BODY_CLASS} space-y-3`}>
        {groups.map((slots, gi) => (
          <div key={slots[0] ?? gi} className="grid grid-cols-4 gap-2">
            {slots.map((slot) => (
              <button
                key={slot}
                type="button"
                aria-pressed={slot === selected}
                onClick={() => onPick(slot)}
                className={`${mesaSelectionChipShellClass} ${mesaSelectionChipStrongClass(slot === selected)} py-2 text-[15px] font-semibold tabular-nums`}
              >
                {slot}
              </button>
            ))}
          </div>
        ))}
      </div>
      <p className={`${SHEET_BODY_CLASS} mt-3 text-xs text-brand-text-muted`}>{t.timeNote}</p>
    </CustomerMenuBottomSheet>
  );
}
