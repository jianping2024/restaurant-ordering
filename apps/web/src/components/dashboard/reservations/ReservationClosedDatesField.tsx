'use client';

import { useState } from 'react';
import {
  ReservationMonthCalendar,
  monthStart,
} from '@/components/reservations/ReservationMonthCalendar';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { formatCalendarDayWithWeekday } from '@/lib/format-dashboard-date';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getReservationMessages } from '@/lib/i18n/reservation-messages';
import {
  restaurantDayWindows,
  type RestaurantBusinessHours,
} from '@/lib/restaurant-business-hours';
import {
  reservationClosedDatesLast,
  reservationWeekdayKey,
} from '@/lib/reservations/reservation-rules';

type Props = {
  /** Store-local calendar day. */
  today: string;
  hours: RestaurantBusinessHours;
  value: readonly string[];
  onChange: (dates: string[]) => void;
};

/** Days without online booking: tap a day to close it, tap again (or ×) to reopen. */
export function ReservationClosedDatesField({ today, hours, value, onChange }: Props) {
  const { lang } = useLanguage();
  const t = getReservationMessages(lang).settings.closedDates;
  const [view, setView] = useState(() => monthStart(today));
  const last = reservationClosedDatesLast(today);

  const isClosed = (ymd: string) => value.includes(ymd);
  const isEnabled = (ymd: string) =>
    ymd >= today &&
    ymd <= last &&
    (isClosed(ymd) || restaurantDayWindows(hours, reservationWeekdayKey(ymd)).length > 0);
  const toggle = (ymd: string) =>
    onChange(isClosed(ymd) ? value.filter((d) => d !== ymd) : [...value, ymd].sort());

  return (
    <div className="mt-6 border-t border-brand-border pt-5" data-testid="reservation-closed-dates">
      <h3 className="text-sm font-semibold text-brand-text">{t.title}</h3>
      <p className="mt-1 text-[13px] text-brand-text-muted">{t.hint}</p>
      <div className="mt-4 grid gap-6 md:grid-cols-[20rem_minmax(0,1fr)]">
        <div className="w-full max-w-xs">
          <ReservationMonthCalendar
            today={today}
            last={last}
            view={view}
            onView={setView}
            isEnabled={isEnabled}
            isPressed={isClosed}
            dayClass={(ymd) =>
              isClosed(ymd)
                ? 'mesa-alert-danger !rounded-full font-semibold line-through'
                : isEnabled(ymd)
                  ? 'text-brand-text hover:bg-brand-gold/10'
                  : 'text-brand-text-muted/60'
            }
            todayDotClass="bg-brand-gold"
            onPick={toggle}
            lang={lang}
          />
          <p className="mt-2 text-xs text-brand-text-muted">{t.legend}</p>
        </div>
        <div className="min-w-0">
          <p className="text-[13px] font-semibold text-brand-text-muted">
            {value.length ? fillTemplate(t.count, { count: value.length }) : t.empty}
          </p>
          {value.length ? (
            <ul className="mt-2 flex flex-wrap gap-2">
              {value.map((ymd) => {
                const day = formatCalendarDayWithWeekday(lang, ymd);
                return (
                  <li
                    key={ymd}
                    className="inline-flex items-center gap-1 rounded-full border border-brand-border bg-brand-bg py-1 pl-3 pr-1 text-sm tabular-nums text-brand-text"
                  >
                    {day}
                    <button
                      type="button"
                      aria-label={fillTemplate(t.remove, { date: day })}
                      onClick={() => toggle(ymd)}
                      className="h-7 w-7 rounded-full text-brand-text-muted hover:bg-brand-border/40 hover:text-brand-text"
                    >
                      ×
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : null}
          <p className="mt-4 text-[13px] leading-relaxed text-brand-text-muted">{t.note}</p>
        </div>
      </div>
    </div>
  );
}
