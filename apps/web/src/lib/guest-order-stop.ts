/**
 * Sole guest open-table order-stop schedule + wall-clock gate.
 * No cron / stored "stopped" flag — evaluate `now` against business hours + config.
 */

import {
  normalizeRestaurantBusinessHours,
  restaurantTodayWindows,
  type RestaurantBusinessHours,
  type RestaurantHoursWindow,
  type RestaurantWeekdayKey,
} from '@/lib/restaurant-business-hours';
import { normalizeHmInput } from '@/lib/number-input';
import { zonedWeekdayMinutes } from '@/lib/zoned-time';

export const GUEST_ORDER_STOP_AFTER_CLOSE_MINUTES_DEFAULT = 60;
export const GUEST_ORDER_STOP_AFTER_CLOSE_MINUTES_MIN = 0;
export const GUEST_ORDER_STOP_AFTER_CLOSE_MINUTES_MAX = 12 * 60;

const TIME_RE = /^([01]?\d|2[0-3]):([0-5]\d)$/;

export type GuestOrderStopConfig = {
  times: string[];
  afterCloseMinutes: number;
};

export type GuestOrderStopDecision =
  | { blocked: false }
  | {
      blocked: true;
      stopAt: string;
      /** Today's business windows for notice copy, e.g. "12:00–15:00 · 19:00–23:00". */
      hoursLabel: string;
    };

export function emptyGuestOrderStopConfig(): GuestOrderStopConfig {
  return {
    times: [],
    afterCloseMinutes: GUEST_ORDER_STOP_AFTER_CLOSE_MINUTES_DEFAULT,
  };
}

function parseHm(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const t = raw.trim().slice(0, 5);
  if (!TIME_RE.test(t)) return null;
  const [h, m] = t.split(':');
  return `${h!.padStart(2, '0')}:${m}`;
}

function minutesOfDay(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h! * 60 + m!;
}

/**
 * First draft stop-time row that is blank or invalid HH:MM, or null when every row is valid.
 * Used before saving when guest order stop is enabled so half-typed or blank rows are not silently dropped.
 */
export function findInvalidGuestOrderStopTimeIndex(times: readonly string[]): number | null {
  for (let index = 0; index < times.length; index++) {
    if (!normalizeHmInput(times[index] ?? '')) return index;
  }
  return null;
}

/** Normalize DB / API payload. */
export function normalizeGuestOrderStopConfig(value: unknown): GuestOrderStopConfig {
  const empty = emptyGuestOrderStopConfig();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return empty;
  const row = value as Record<string, unknown>;
  const timesRaw = Array.isArray(row.times) ? row.times : [];
  const times: string[] = [];
  const seen = new Set<string>();
  for (const item of timesRaw) {
    const hm = parseHm(item);
    if (!hm || seen.has(hm)) continue;
    seen.add(hm);
    times.push(hm);
  }
  times.sort((a, b) => minutesOfDay(a) - minutesOfDay(b));

  const rawGrace = row.after_close_minutes ?? row.afterCloseMinutes;
  const n =
    typeof rawGrace === 'number'
      ? rawGrace
      : typeof rawGrace === 'string'
        ? Number(rawGrace)
        : NaN;
  const grace = Number.isFinite(n)
    ? Math.min(
        GUEST_ORDER_STOP_AFTER_CLOSE_MINUTES_MAX,
        Math.max(GUEST_ORDER_STOP_AFTER_CLOSE_MINUTES_MIN, Math.round(n)),
      )
    : empty.afterCloseMinutes;

  return { times, afterCloseMinutes: grace };
}

/** PATCH body → config or null (invalid) / undefined (absent). */
export function parseGuestOrderStopPatch(body: unknown): GuestOrderStopConfig | undefined | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return undefined;
  if (!('guestOrderStop' in body)) return undefined;
  const raw = (body as { guestOrderStop?: unknown }).guestOrderStop;
  if (raw === null) return emptyGuestOrderStopConfig();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

  const row = raw as Record<string, unknown>;
  if ('times' in row && row.times !== undefined && !Array.isArray(row.times)) return null;
  if (Array.isArray(row.times)) {
    for (const item of row.times) {
      if (typeof item === 'string' && item.trim() && !parseHm(item)) return null;
    }
  }
  if ('afterCloseMinutes' in row && row.afterCloseMinutes !== undefined) {
    const n =
      typeof row.afterCloseMinutes === 'number'
        ? row.afterCloseMinutes
        : typeof row.afterCloseMinutes === 'string'
          ? Number(row.afterCloseMinutes)
          : NaN;
    if (!Number.isFinite(n)) return null;
    const rounded = Math.round(n);
    if (
      rounded < GUEST_ORDER_STOP_AFTER_CLOSE_MINUTES_MIN ||
      rounded > GUEST_ORDER_STOP_AFTER_CLOSE_MINUTES_MAX
    ) {
      return null;
    }
  }

  return normalizeGuestOrderStopConfig({
    times: row.times,
    after_close_minutes: row.afterCloseMinutes ?? row.after_close_minutes,
  });
}

export function guestOrderStopToDbJson(config: GuestOrderStopConfig): {
  times: string[];
  after_close_minutes: number;
} {
  const normalized = normalizeGuestOrderStopConfig(config);
  return {
    times: normalized.times,
    after_close_minutes: normalized.afterCloseMinutes,
  };
}

export function guestOrderStopToApiJson(config: GuestOrderStopConfig): {
  times: string[];
  afterCloseMinutes: number;
} {
  const normalized = normalizeGuestOrderStopConfig(config);
  return {
    times: normalized.times,
    afterCloseMinutes: normalized.afterCloseMinutes,
  };
}

function coverageContains(
  minutes: number,
  open: string,
  close: string,
  graceMinutes: number,
): boolean {
  const openM = minutesOfDay(open);
  const closeM = minutesOfDay(close);
  const endM = closeM + graceMinutes;

  if (openM < closeM) {
    // Same calendar day window; grace may spill past midnight.
    if (endM <= 24 * 60) {
      return minutes >= openM && minutes < endM;
    }
    return minutes >= openM || minutes < endM - 24 * 60;
  }

  // Overnight business window (open >= close).
  return minutes >= openM || minutes < endM;
}

/** Minutes since open along the coverage arc; null if outside coverage. */
function positionFromOpen(
  minutes: number,
  open: string,
  close: string,
  graceMinutes: number,
): number | null {
  if (!coverageContains(minutes, open, close, graceMinutes)) return null;
  const openM = minutesOfDay(open);
  let pos = minutes - openM;
  if (pos < 0) pos += 24 * 60;
  return pos;
}

/** A configured stop time counts for a window only inside [open, close) — never in grace. */
function stopTimeInWindow(time: string, window: RestaurantHoursWindow): boolean {
  return coverageContains(minutesOfDay(time), window.open, window.close, 0);
}

/** Sole per-window stop rule: earliest configured time inside the window, else close. */
function stopForWindow(
  window: RestaurantHoursWindow,
  stopTimes: string[],
): string {
  const inWindow = stopTimes.filter((t) => stopTimeInWindow(t, window));
  if (!inWindow.length) return window.close;
  inWindow.sort((a, b) => {
    const pa = positionFromOpen(minutesOfDay(a), window.open, window.close, 0) ?? 0;
    const pb = positionFromOpen(minutesOfDay(b), window.open, window.close, 0) ?? 0;
    return pa - pb;
  });
  return inWindow[0]!;
}

function weekdayYesterday(weekday: 1 | 2 | 3 | 4 | 5 | 6 | 7): RestaurantWeekdayKey {
  const y = weekday === 1 ? 7 : ((weekday - 1) as 1 | 2 | 3 | 4 | 5 | 6 | 7);
  return String(y) as RestaurantWeekdayKey;
}

export function formatGuestOrderHoursLabel(
  hours: RestaurantBusinessHours,
  timeZone: string,
  now: Date = new Date(),
): string {
  const windows = restaurantTodayWindows(hours, timeZone, now);
  if (!windows.length) return '';
  return windows.map((w) => `${w.open}–${w.close}`).join(' · ');
}

/**
 * Sole gate: enabled + inside a business window (through close + grace)
 * + at/after that window's stop time (configured times in-window, else close).
 */
export function resolveGuestOrderStop(params: {
  enabled: boolean;
  config: GuestOrderStopConfig | unknown;
  businessHours: RestaurantBusinessHours | unknown;
  /** `restaurants.timezone` — the business hours' wall clock. */
  timeZone: string;
  now?: Date;
}): GuestOrderStopDecision {
  if (!params.enabled) return { blocked: false };

  const config = normalizeGuestOrderStopConfig(params.config);
  const hours = normalizeRestaurantBusinessHours(params.businessHours);
  const now = params.now ?? new Date();
  const { weekday, minutes } = zonedWeekdayMinutes(now, params.timeZone);
  const grace = config.afterCloseMinutes;
  const hoursLabel = formatGuestOrderHoursLabel(hours, params.timeZone, now);

  const dayKeys: RestaurantWeekdayKey[] = [
    String(weekday) as RestaurantWeekdayKey,
    weekdayYesterday(weekday),
  ];

  let blockedStop: string | null = null;

  for (const dayKey of dayKeys) {
    const windows = hours.week[dayKey] ?? [];
    for (const window of windows) {
      const posNow = positionFromOpen(minutes, window.open, window.close, grace);
      if (posNow == null) continue;

      const stopAt = stopForWindow(window, config.times);
      const posStop = positionFromOpen(
        minutesOfDay(stopAt),
        window.open,
        window.close,
        grace,
      );
      // stopAt is always inside [open, close] so within coverage with grace.
      if (posStop == null) continue;
      if (posNow >= posStop) {
        blockedStop = stopAt;
        break;
      }
    }
    if (blockedStop) break;
  }

  if (!blockedStop) return { blocked: false };
  return { blocked: true, stopAt: blockedStop, hoursLabel };
}

export type GuestOrderStopCoverage = {
  /** False → no business window on any day: the gate never blocks. */
  hasBusinessHours: boolean;
  /** Distinct weekly windows (by open–close) with the stop time the gate will use. */
  windows: Array<{ open: string; close: string; stopAt: string }>;
  /** Configured times that fall inside no business window on any day (ignored by the gate). */
  unusedTimes: string[];
};

/**
 * Settings-side view of what `resolveGuestOrderStop` will enforce — same
 * `stopForWindow` / `stopTimeInWindow` rules, so the hint can never drift from the gate.
 */
export function describeGuestOrderStopCoverage(params: {
  config: GuestOrderStopConfig | unknown;
  businessHours: RestaurantBusinessHours | unknown;
}): GuestOrderStopCoverage {
  const config = normalizeGuestOrderStopConfig(params.config);
  const hours = normalizeRestaurantBusinessHours(params.businessHours);

  const byKey = new Map<string, RestaurantHoursWindow>();
  for (const windows of Object.values(hours.week)) {
    for (const w of windows ?? []) byKey.set(`${w.open}-${w.close}`, w);
  }
  const distinct = Array.from(byKey.values()).sort(
    (a, b) => minutesOfDay(a.open) - minutesOfDay(b.open),
  );

  return {
    hasBusinessHours: distinct.length > 0,
    windows: distinct.map((w) => ({
      open: w.open,
      close: w.close,
      stopAt: stopForWindow(w, config.times),
    })),
    unusedTimes: config.times.filter((t) => !distinct.some((w) => stopTimeInWindow(t, w))),
  };
}

/** Guest-facing notice body (one sentence). */
export function formatGuestOrderStopNotice(params: {
  hoursLabel: string;
  stopAt: string;
  template: string;
}): string {
  const hours = params.hoursLabel.trim() || '—';
  return params.template
    .replaceAll('{hours}', hours)
    .replaceAll('{stop}', params.stopAt);
}
