import {
  ANALYTICS_RANGES,
  type AnalyticsRange,
  type AnalyticsDateWindow,
} from '@/lib/analytics/analytics.types';
import {
  addCalendarDays,
  buildDateKeySeries,
  calendarDateInTimezone,
  zonedDayStartUtcIso,
} from '@/lib/zoned-time';

const ANALYTICS_RANGE_SET = new Set<string>(ANALYTICS_RANGES);

export function parseAnalyticsRange(raw: string | null): AnalyticsRange | null {
  if (!raw) return 'day';
  if (ANALYTICS_RANGE_SET.has(raw)) return raw as AnalyticsRange;
  // Legacy bookmarks during transition
  if (raw === '7d' || raw === '30d') return 'day';
  return null;
}

export type TodayZonedWindow = {
  today: string;
  startUtc: string;
  endExclusiveUtc: string;
};

/** Restaurant-zone calendar day for dashboard “today” KPIs (revenue by opened_at). */
export function resolveTodayZonedWindow(timeZone: string, now: Date = new Date()): TodayZonedWindow {
  const today = calendarDateInTimezone(now, timeZone);
  return {
    today,
    startUtc: zonedDayStartUtcIso(today, timeZone),
    endExclusiveUtc: zonedDayStartUtcIso(addCalendarDays(today, 1), timeZone),
  };
}

/** Multi-year sealed daily lookback for `year` grain (leading empty years are trimmed). */
const ANALYTICS_YEAR_LOOKBACK_YEARS = 5;

function yearStart(today: string): string {
  return `${today.slice(0, 4)}-01-01`;
}

function multiYearStart(today: string, years: number): string {
  const currentYear = Number(today.slice(0, 4));
  return `${currentYear - Math.max(1, years) + 1}-01-01`;
}

/**
 * Resolve the max calendar window used to load/seal source days for a grain.
 * Chart period trimming (first activity) happens after aggregation.
 */
export function resolveAnalyticsDateWindow(
  range: AnalyticsRange,
  timeZone: string,
  now: Date = new Date(),
): AnalyticsDateWindow {
  const today = calendarDateInTimezone(now, timeZone);
  const endDate = today;

  let startDate: string;
  if (range === 'day') {
    startDate = addCalendarDays(today, -29);
  } else if (range === 'year') {
    startDate = multiYearStart(today, ANALYTICS_YEAR_LOOKBACK_YEARS);
  } else {
    startDate = yearStart(today);
  }

  return {
    range,
    today,
    startDate,
    endDate,
    startUtc: zonedDayStartUtcIso(startDate, timeZone),
    endExclusiveUtc: zonedDayStartUtcIso(addCalendarDays(endDate, 1), timeZone),
    dateKeys: buildDateKeySeries(startDate, endDate),
  };
}
