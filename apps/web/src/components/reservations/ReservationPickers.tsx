'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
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

const QUICK_PARTY_VALUES = [1, 2, 3, 4, 5] as const;
const QUICK_PARTY_MORE = 6;
const DATE_STRIP_DAYS = 14;

export function ReservationLargePartyHint({ t }: { t: GuestMessages }) {
  return (
    <p className="mt-3 rounded-xl border border-brand-gold/30 bg-brand-gold/10 px-3 py-2.5 text-xs leading-relaxed text-brand-text">
      {t.largePartyHint}
    </p>
  );
}

/**
 * Single-row guest count selector (1–5 + 6+ stepper trigger) — zero truncation on mobile.
 */
export function ReservationPartySelector({
  party,
  onParty,
  onOpenMore,
  label,
}: {
  party: number;
  onParty: (n: number) => void;
  onOpenMore: () => void;
  label: string;
}) {
  const moreSelected = party >= QUICK_PARTY_MORE;
  return (
    <div className="grid grid-cols-6 gap-1.5" role="group" aria-label={label}>
      {QUICK_PARTY_VALUES.map((n) => {
        const selected = party === n;
        return (
          <button
            key={n}
            type="button"
            aria-pressed={selected}
            onClick={() => onParty(n)}
            className={`min-h-11 rounded-xl border text-[15px] font-semibold tabular-nums transition-colors ${mesaSelectionChipStrongClass(selected)}`}
          >
            {n}
          </button>
        );
      })}
      <button
        type="button"
        aria-pressed={moreSelected}
        onClick={onOpenMore}
        className={`min-h-11 rounded-xl border text-[15px] font-semibold tabular-nums transition-colors ${mesaSelectionChipStrongClass(moreSelected)}`}
      >
        {moreSelected ? (party > QUICK_PARTY_MORE ? party : `${QUICK_PARTY_MORE}+`) : `${QUICK_PARTY_MORE}+`}
      </button>
    </div>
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
        <Button type="button" size="action" className="w-full" onClick={onClose}>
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
          className="h-12 w-20 rounded-xl border border-brand-border bg-brand-bg text-center text-2xl font-semibold tabular-nums text-brand-text"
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

function shortWeekday(lang: UILanguage, ymd: string): string {
  return new Intl.DateTimeFormat(UI_LOCALE_BY_LANG[lang], {
    weekday: 'short',
    timeZone: 'UTC',
  }).format(new Date(`${ymd}T12:00:00Z`));
}

/**
 * Horizontal snap-scroll strip of upcoming days (next 14 days in range, plus `selected` if it
 * lies beyond the strip from the calendar sheet).
 */
export function ReservationDateStrip({
  today,
  last,
  selected,
  isOpen,
  onPick,
  lang,
  t,
}: {
  today: string;
  last: string;
  selected: string;
  isOpen: (ymd: string) => boolean;
  onPick: (ymd: string) => void;
  lang: UILanguage;
  t: GuestMessages;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const days = useMemo(() => {
    const out: string[] = [];
    let d = today;
    for (let i = 0; i < DATE_STRIP_DAYS && d <= last; i += 1) {
      out.push(d);
      d = addCalendarDays(d, 1);
    }
    if (selected && !out.includes(selected) && selected >= today && selected <= last) {
      out.push(selected);
    }
    return out;
  }, [today, last, selected]);

  useEffect(() => {
    const strip = ref.current;
    const on = strip?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!strip || !on) return;
    strip.scrollLeft = Math.max(0, on.offsetLeft - strip.clientWidth / 2 + on.clientWidth / 2);
  }, [selected]);

  const tomorrow = addCalendarDays(today, 1);

  return (
    <div
      ref={ref}
      className="-mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]"
      role="group"
      aria-label={t.date}
      data-testid="reservation-date-strip"
    >
      {days.map((ymd) => {
        const bookable = isOpen(ymd);
        const isSelected = ymd === selected;
        const tag = ymd === today ? t.today : ymd === tomorrow ? t.tomorrow : '';
        return (
          <button
            key={ymd}
            type="button"
            disabled={!bookable}
            aria-pressed={isSelected}
            onClick={() => onPick(ymd)}
            className={`flex min-h-[68px] w-[62px] shrink-0 snap-start flex-col items-center justify-center gap-0.5 rounded-2xl border px-1 py-2 transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              isSelected
                ? 'border-brand-ink bg-brand-ink text-brand-on-ink shadow-sm'
                : 'border-brand-border bg-brand-bg text-brand-text hover:border-brand-gold/50'
            }`}
          >
            <span
              className={`text-[11px] font-semibold ${
                isSelected ? 'text-brand-on-ink/80' : 'text-brand-text-muted'
              }`}
            >
              {shortWeekday(lang, ymd)}
            </span>
            <span
              className={`text-lg font-bold leading-tight tabular-nums ${
                !bookable ? 'line-through' : ''
              }`}
            >
              {Number(ymd.slice(8, 10))}
            </span>
            <span
              className={`min-h-[12px] truncate max-w-full text-[10px] font-semibold leading-3 ${
                isSelected ? 'text-brand-on-ink/90' : 'text-brand-gold'
              }`}
            >
              {tag || '\u00A0'}
            </span>
          </button>
        );
      })}
    </div>
  );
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

function windowRangeLabel(slots: readonly string[]): string {
  if (!slots.length) return '';
  if (slots.length === 1) return slots[0];
  return `${slots[0]}–${slots[slots.length - 1]}`;
}

/**
 * Sole inline time-slot grid (replaces both the duplicate Time dropdown and clipped horizontal
 * strip). When a day has multiple business windows, shows range tabs (`12:00–14:30`,
 * `19:00–22:00`) so any restaurant schedule works without hardcoded meal labels.
 */
export function ReservationTimeGrid({
  groups,
  selected,
  onPick,
  label,
}: {
  groups: readonly (readonly string[])[];
  selected: string | null;
  onPick: (slot: string) => void;
  label: string;
}) {
  const [activeWindow, setActiveWindow] = useState(0);

  const selectedWindow = useMemo(() => {
    if (!selected) return -1;
    return groups.findIndex((g) => g.includes(selected));
  }, [groups, selected]);

  useEffect(() => {
    if (selectedWindow >= 0) {
      setActiveWindow(selectedWindow);
    } else {
      setActiveWindow((prev) => Math.min(prev, Math.max(0, groups.length - 1)));
    }
  }, [selectedWindow, groups.length]);

  const safeIndex = Math.min(activeWindow, Math.max(0, groups.length - 1));
  const currentSlots = groups[safeIndex] ?? [];

  return (
    <div data-testid="reservation-time-grid">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <span className="text-[13px] font-semibold text-brand-text-muted">{label}</span>
        {groups.length > 1 ? (
          <div
            className="inline-flex rounded-lg border border-brand-border/80 bg-brand-bg p-0.5"
            role="tablist"
            aria-label={label}
          >
            {groups.map((slots, gi) => {
              const active = gi === safeIndex;
              return (
                <button
                  key={slots[0] ?? gi}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveWindow(gi)}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold tabular-nums transition-colors ${
                    active
                      ? 'bg-brand-card text-brand-text shadow-sm'
                      : 'text-brand-text-muted hover:text-brand-text'
                  }`}
                >
                  {windowRangeLabel(slots)}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>
      <div className="grid grid-cols-4 gap-2" role="group" aria-label={label}>
        {currentSlots.map((slot) => (
          <button
            key={slot}
            type="button"
            aria-pressed={slot === selected}
            onClick={() => onPick(slot)}
            className={`${mesaSelectionChipShellClass} ${mesaSelectionChipStrongClass(slot === selected)} min-h-11 py-2 text-[14px] font-semibold tabular-nums`}
          >
            {slot}
          </button>
        ))}
      </div>
    </div>
  );
}
