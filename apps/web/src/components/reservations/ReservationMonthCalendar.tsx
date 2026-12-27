'use client';

import { Button } from '@/components/ui/Button';
import type { UILanguage } from '@/lib/i18n';
import { UI_LOCALE_BY_LANG } from '@/lib/i18n/messages';
import { getReservationMessages } from '@/lib/i18n/reservation-messages';
import { reservationWeekdayKey } from '@/lib/reservations/reservation-rules';
import { addCalendarDays } from '@/lib/zoned-time';

export function monthStart(ymd: string): string {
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

/**
 * Sole reservation month calendar (guest date sheet + settings closed dates): month paging
 * between `today` and `last`, today dot. The caller owns what a day means — enabled, pressed
 * and its colours.
 */
export function ReservationMonthCalendar({
  today,
  last,
  view,
  onView,
  isEnabled,
  isPressed,
  dayClass,
  todayDotClass,
  onPick,
  lang,
}: {
  /** Store-local today / last day that can be paged to. */
  today: string;
  last: string;
  /** First day of the month shown. */
  view: string;
  onView: (first: string) => void;
  isEnabled: (ymd: string) => boolean;
  isPressed: (ymd: string) => boolean;
  dayClass: (ymd: string) => string;
  todayDotClass: string;
  onPick: (ymd: string) => void;
  lang: UILanguage;
}) {
  const t = getReservationMessages(lang).calendar;
  return (
    <div>
      <div className="flex items-center justify-between">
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
        {monthCells(view).map((ymd, i) =>
          ymd ? (
            <button
              key={ymd}
              type="button"
              disabled={!isEnabled(ymd)}
              aria-pressed={isPressed(ymd)}
              data-date={ymd}
              onClick={() => onPick(ymd)}
              className={`relative aspect-square rounded-full text-base tabular-nums ${dayClass(ymd)}`}
            >
              {Number(ymd.slice(8, 10))}
              {ymd === today ? (
                <span
                  aria-hidden
                  className={`absolute bottom-1.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full ${todayDotClass}`}
                />
              ) : null}
            </button>
          ) : (
            <span key={`blank-${i}`} />
          ),
        )}
      </div>
    </div>
  );
}
