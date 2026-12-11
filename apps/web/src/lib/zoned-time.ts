/**
 * Sole restaurant wall-clock helpers. Every caller passes the restaurant's zone
 * (`restaurants.timezone`) — there is no default zone here on purpose.
 */

/** Sole supported restaurant zones (DB check `restaurants_timezone_check`). */
export const RESTAURANT_TIMEZONES = ['Europe/Lisbon', 'Atlantic/Madeira', 'Atlantic/Azores'] as const;

export type RestaurantTimeZone = (typeof RESTAURANT_TIMEZONES)[number];

/** Column default for new rows; parse fallback only for an absent DB value. */
export const RESTAURANT_TIMEZONE_DEFAULT: RestaurantTimeZone = 'Europe/Lisbon';

export function isRestaurantTimeZone(raw: unknown): raw is RestaurantTimeZone {
  return typeof raw === 'string' && (RESTAURANT_TIMEZONES as readonly string[]).includes(raw);
}

/** Parse `restaurants.timezone` (DB guarantees one of RESTAURANT_TIMEZONES). */
export function parseRestaurantTimeZone(raw: unknown): RestaurantTimeZone {
  return isRestaurantTimeZone(raw) ? raw : RESTAURANT_TIMEZONE_DEFAULT;
}

/**
 * Zone suggested by the storefront location (Portugal only).
 * Azores ≈ lon −31…−24.5, Madeira ≈ lon −17.5…−16 & lat 32…33.5; else mainland.
 */
export function suggestRestaurantTimeZoneFromGeo(
  lat: number | null | undefined,
  lng: number | null | undefined,
): RestaurantTimeZone | null {
  if (typeof lat !== 'number' || typeof lng !== 'number') return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat >= 36 && lat <= 40.5 && lng >= -31.5 && lng <= -24.5) return 'Atlantic/Azores';
  if (lat >= 32 && lat <= 33.5 && lng >= -17.5 && lng <= -16) return 'Atlantic/Madeira';
  return 'Europe/Lisbon';
}

/** Local `YYYY-MM-DD`, hour and minute at `date` in `timeZone`. */
export function getZonedCalendarParts(
  date: Date,
  timeZone: string,
): { dateKey: string; hour: number; minute: number } {
  const d = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    hourCycle: 'h23',
  }).formatToParts(date);

  const part = (t: Intl.DateTimeFormatPart['type']) =>
    d.find((p) => p.type === t)?.value ?? '0';

  return {
    dateKey: `${part('year')}-${part('month')}-${part('day')}`,
    hour: Number(part('hour')),
    minute: Number(part('minute')),
  };
}

const ISO_WEEKDAY: Record<string, 1 | 2 | 3 | 4 | 5 | 6 | 7> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

/** Local ISO weekday (1=Mon…7=Sun) + minutes since midnight. */
export function zonedWeekdayMinutes(
  now: Date,
  timeZone: string,
): { weekday: 1 | 2 | 3 | 4 | 5 | 6 | 7; minutes: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone,
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  ) as Record<string, string>;
  return {
    weekday: ISO_WEEKDAY[parts.weekday ?? 'Mon'] ?? 1,
    minutes: Number(parts.hour ?? '0') * 60 + Number(parts.minute ?? '0'),
  };
}

export function calendarDateInTimezone(date: Date, timeZone: string): string {
  return getZonedCalendarParts(date, timeZone).dateKey;
}

export function addCalendarDays(dateStr: string, delta: number): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day + delta));
  return utc.toISOString().slice(0, 10);
}

export function daysBetweenInclusive(start: string, end: string): number {
  const [ys, ms, ds] = start.split('-').map(Number);
  const [ye, me, de] = end.split('-').map(Number);
  const startMs = Date.UTC(ys, ms - 1, ds);
  const endMs = Date.UTC(ye, me - 1, de);
  return Math.floor((endMs - startMs) / 86_400_000) + 1;
}

/** UTC instant of local midnight starting `dateStr` in `timeZone`. */
export function zonedDayStartUtcIso(dateStr: string, timeZone: string): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  const baseMs = Date.UTC(year, month - 1, day - 2, 0, 0, 0);
  let previousDate = '';
  for (let offsetMinutes = 0; offsetMinutes < 96 * 60; offsetMinutes += 30) {
    const candidate = new Date(baseMs + offsetMinutes * 60_000);
    const currentDate = calendarDateInTimezone(candidate, timeZone);
    if (currentDate === dateStr && previousDate !== dateStr) {
      return candidate.toISOString();
    }
    previousDate = currentDate;
  }
  throw new Error(`zoned_day_start_not_found:${dateStr}:${timeZone}`);
}

/** Local wall clock (`YYYY-MM-DD`, `HH:mm`) in `timeZone` → UTC ISO (e.g. `resolve_buffet_prices` p_at). */
export function zonedWallTimeToUtcIso(date: string, time: string, timeZone: string): string {
  const d = date.slice(0, 10);
  const [hh, mm] = time.split(':').map((x) => parseInt(x, 10) || 0);
  const guess = new Date(`${d}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00Z`);
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const read = (utc: Date) => {
    const parts = fmt.formatToParts(utc);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
    return {
      y: parseInt(get('year'), 10),
      mo: parseInt(get('month'), 10),
      day: parseInt(get('day'), 10),
      h: parseInt(get('hour'), 10),
      m: parseInt(get('minute'), 10),
    };
  };
  // Wall clock read back as if UTC; the difference is the zone offset at that instant.
  const wallMs = (utcMs: number) => {
    const p = read(new Date(utcMs));
    return Date.UTC(p.y, p.mo - 1, p.day, p.h === 24 ? 0 : p.h, p.m);
  };
  const g = guess.getTime();
  let t = g - (wallMs(g) - g);
  t = g - (wallMs(t) - t); // re-apply with the offset at the candidate (DST edge)
  return new Date(t).toISOString();
}

export function buildDateKeySeries(startDate: string, endDate: string): string[] {
  const keys: string[] = [];
  let cursor = startDate;
  while (cursor <= endDate) {
    keys.push(cursor);
    cursor = addCalendarDays(cursor, 1);
  }
  return keys;
}

export function sessionDateKeyFromIso(iso: string, timeZone: string): string {
  return calendarDateInTimezone(new Date(iso), timeZone);
}

