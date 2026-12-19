import type { UILanguage } from '@/lib/i18n';
import { UI_LOCALE_BY_LANG } from '@/lib/i18n/messages';
import { calendarDateInTimezone } from '@/lib/zoned-time';

/** Staff/guest on-screen times — always the restaurant's zone (`restaurants.timezone`). */

/** Same-day collections show time only; older rows include date for multi-day sessions. */
export function formatCollectedPaymentTime(
  lang: UILanguage,
  iso: string,
  timeZone: string,
  now = new Date(),
): string {
  const locale = UI_LOCALE_BY_LANG[lang];
  const at = new Date(iso);
  const sameDay = calendarDateInTimezone(at, timeZone) === calendarDateInTimezone(now, timeZone);
  return new Intl.DateTimeFormat(locale, {
    ...(sameDay ? {} : { month: '2-digit', day: '2-digit' }),
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  }).format(at);
}

/** Stable zh overview line (Node vs mobile ICU differ on spacing around weekday). */
export function formatOverviewDate(lang: UILanguage, timeZone: string, date = new Date()): string {
  const locale = UI_LOCALE_BY_LANG[lang];
  const opts: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'long',
    timeZone,
  };
  if (lang === 'zh') {
    const parts = new Intl.DateTimeFormat(locale, opts).formatToParts(date);
    const year = parts.find((p) => p.type === 'year')?.value ?? '';
    const month = parts.find((p) => p.type === 'month')?.value ?? '';
    const day = parts.find((p) => p.type === 'day')?.value ?? '';
    const weekday = parts.find((p) => p.type === 'weekday')?.value ?? '';
    return `${year}年${month}月${day}日 ${weekday}`;
  }
  return new Intl.DateTimeFormat(locale, opts).format(date);
}

/**
 * A store-local calendar day (`YYYY-MM-DD`, e.g. `reservations.reservation_date`) with its
 * weekday — zh `12月20日 周六`, en `Sat 20 Dec`. No zone shift: the day is already local.
 */
export function formatCalendarDayWithWeekday(lang: UILanguage, ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const at = new Date(Date.UTC(y, m - 1, d, 12));
  const locale = UI_LOCALE_BY_LANG[lang];
  if (lang === 'zh') {
    const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(at);
    return `${m}月${d}日 ${weekday}`;
  }
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  }).format(at);
}

/** Customer menu submitted-order groups — restaurant zone so SSR and mobile hydrate consistently. */
export function formatCustomerOrderSubmittedTime(
  lang: UILanguage,
  iso: string,
  timeZone: string,
): string {
  return new Intl.DateTimeFormat(UI_LOCALE_BY_LANG[lang], {
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  }).format(new Date(iso));
}
