/**
 * Guest-facing restaurant weekly hours (sole shape), in `restaurants.timezone` wall clock.
 * Not print_agent_config.schedule.
 */

import { zonedWeekdayMinutes } from '@/lib/zoned-time';

export type RestaurantHoursWindow = { open: string; close: string };

export type RestaurantWeekdayKey = '1' | '2' | '3' | '4' | '5' | '6' | '7';

/** weekday 1=Mon … 7=Sun (ISO). */
export type RestaurantBusinessHours = {
  week: Partial<Record<RestaurantWeekdayKey, RestaurantHoursWindow[]>>;
};

/** Seed when turning a closed day on (settings editor). */
export const DEFAULT_RESTAURANT_DAY_WINDOW: RestaurantHoursWindow = {
  open: '12:00',
  close: '22:00',
};

/** Seed for an added second segment (e.g. dinner after lunch). */
export const DEFAULT_RESTAURANT_EXTRA_WINDOW: RestaurantHoursWindow = {
  open: '19:00',
  close: '23:00',
};

export const RESTAURANT_WEEKDAY_KEYS: RestaurantWeekdayKey[] = [
  '1',
  '2',
  '3',
  '4',
  '5',
  '6',
  '7',
];

export const RESTAURANT_WEEKDAY_KEYS_MON_FRI: RestaurantWeekdayKey[] = [
  '1',
  '2',
  '3',
  '4',
  '5',
];

const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;

export function emptyRestaurantBusinessHours(): RestaurantBusinessHours {
  return { week: {} };
}

function parseTime(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const t = raw.trim().slice(0, 5);
  if (!TIME_RE.test(t)) return null;
  const [h, m] = t.split(':');
  return `${h!.padStart(2, '0')}:${m}`;
}

function parseWindows(value: unknown): RestaurantHoursWindow[] {
  if (!Array.isArray(value)) return [];
  const out: RestaurantHoursWindow[] = [];
  for (const row of value) {
    if (!row || typeof row !== 'object') continue;
    const open = parseTime((row as { open?: unknown }).open);
    const close = parseTime((row as { close?: unknown }).close);
    if (!open || !close || open === close) continue;
    out.push({ open, close });
  }
  return out;
}

export type RestaurantHoursWindowValidationReason = 'incomplete' | 'same_time';

export type InvalidRestaurantHoursWindow = {
  day: RestaurantWeekdayKey;
  index: number;
  reason: RestaurantHoursWindowValidationReason;
};

/**
 * Sole write check for the settings form and its API: finds the half-typed, malformed or
 * open === close row that `normalizeRestaurantBusinessHours` would silently drop.
 */
export function findInvalidRestaurantHoursWindow(
  value: unknown,
): InvalidRestaurantHoursWindow | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const weekRaw =
    row.week && typeof row.week === 'object' ? (row.week as Record<string, unknown>) : row;
  for (const day of RESTAURANT_WEEKDAY_KEYS) {
    const list = weekRaw[day];
    if (!Array.isArray(list)) continue;
    for (let index = 0; index < list.length; index++) {
      const item = list[index];
      if (!item || typeof item !== 'object') {
        return { day, index, reason: 'incomplete' };
      }
      const open = parseTime((item as { open?: unknown }).open);
      const close = parseTime((item as { close?: unknown }).close);
      if (!open || !close) {
        return { day, index, reason: 'incomplete' };
      }
      if (open === close) {
        return { day, index, reason: 'same_time' };
      }
    }
  }
  return null;
}

/** Normalize DB / API payload. */
export function normalizeRestaurantBusinessHours(value: unknown): RestaurantBusinessHours {
  const empty = emptyRestaurantBusinessHours();
  if (!value || typeof value !== 'object') return empty;
  const row = value as Record<string, unknown>;
  const weekRaw =
    row.week && typeof row.week === 'object' ? (row.week as Record<string, unknown>) : row;
  const week: RestaurantBusinessHours['week'] = {};
  for (const key of ['1', '2', '3', '4', '5', '6', '7'] as const) {
    const windows = parseWindows(weekRaw[key]);
    if (windows.length) week[key] = windows;
  }
  return { week };
}

function minutesOfDay(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h! * 60 + m!;
}

function windowContains(minutes: number, open: string, close: string): boolean {
  const a = minutesOfDay(open);
  const b = minutesOfDay(close);
  if (a < b) return minutes >= a && minutes < b;
  // Overnight: open >= close means through midnight
  return minutes >= a || minutes < b;
}

export function isRestaurantOpenNow(
  hours: RestaurantBusinessHours,
  timeZone: string,
  now: Date = new Date(),
): boolean {
  const { weekday, minutes } = zonedWeekdayMinutes(now, timeZone);
  const windows = hours.week[String(weekday) as keyof typeof hours.week] ?? [];
  return windows.some((w) => windowContains(minutes, w.open, w.close));
}

/** End of the current open window, or null if closed. */
export function restaurantOpenUntilLabel(
  hours: RestaurantBusinessHours,
  timeZone: string,
  now: Date = new Date(),
): string | null {
  const { weekday, minutes } = zonedWeekdayMinutes(now, timeZone);
  const windows = hours.week[String(weekday) as keyof typeof hours.week] ?? [];
  for (const w of windows) {
    if (windowContains(minutes, w.open, w.close)) return w.close;
  }
  return null;
}

export function restaurantTodayWindows(
  hours: RestaurantBusinessHours,
  timeZone: string,
  now: Date = new Date(),
): RestaurantHoursWindow[] {
  const { weekday } = zonedWeekdayMinutes(now, timeZone);
  return hours.week[String(weekday) as keyof typeof hours.week] ?? [];
}

export type RestaurantNextOpen = {
  /** ISO weekday: 1=Mon … 7=Sun */
  weekday: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  open: string;
  isToday: boolean;
  isTomorrow: boolean;
};

/**
 * Next upcoming opening time relative to `now` in `timeZone`, or null when already open
 * or when no opening windows are configured.
 */
export function nextRestaurantOpen(
  hours: RestaurantBusinessHours,
  timeZone: string,
  now: Date = new Date(),
): RestaurantNextOpen | null {
  if (Object.keys(hours.week).length === 0) return null;
  if (isRestaurantOpenNow(hours, timeZone, now)) return null;

  const { weekday, minutes } = zonedWeekdayMinutes(now, timeZone);
  for (let offset = 0; offset < 7; offset++) {
    const targetDay = (((weekday - 1 + offset) % 7) + 1) as 1 | 2 | 3 | 4 | 5 | 6 | 7;
    const windows = hours.week[String(targetDay) as RestaurantWeekdayKey] ?? [];
    if (!windows.length) continue;

    const sorted = [...windows].sort((a, b) => minutesOfDay(a.open) - minutesOfDay(b.open));
    for (const w of sorted) {
      if (offset === 0 && minutesOfDay(w.open) <= minutes) continue;
      return {
        weekday: targetDay,
        open: w.open,
        isToday: offset === 0,
        isTomorrow: offset === 1,
      };
    }
  }
  return null;
}

/** Windows for one weekday in the settings editor (empty = closed). */
export function restaurantDayWindows(
  hours: RestaurantBusinessHours,
  day: RestaurantWeekdayKey,
): RestaurantHoursWindow[] {
  return hours.week[day] ?? [];
}

/**
 * Sole writer for one weekday’s windows in the settings draft.
 * Empty list → day closed. Incomplete HH:mm rows are kept for typing; API normalize drops them on save.
 */
export function setRestaurantDayWindows(
  hours: RestaurantBusinessHours,
  day: RestaurantWeekdayKey,
  windows: RestaurantHoursWindow[],
): RestaurantBusinessHours {
  const week = { ...hours.week };
  if (!windows.length) {
    delete week[day];
  } else {
    week[day] = windows.map((w) => ({ open: w.open, close: w.close }));
  }
  return { ...hours, week };
}

/** Copy source day’s windows onto each target day (Mon–Fri / all-week apply). */
export function applyRestaurantDayWindowsToDays(
  hours: RestaurantBusinessHours,
  sourceDay: RestaurantWeekdayKey,
  targetDays: readonly RestaurantWeekdayKey[],
): RestaurantBusinessHours {
  const windows = restaurantDayWindows(hours, sourceDay).map((w) => ({
    open: w.open,
    close: w.close,
  }));
  let next = hours;
  for (const day of targetDays) {
    next = setRestaurantDayWindows(next, day, windows);
  }
  return next;
}
