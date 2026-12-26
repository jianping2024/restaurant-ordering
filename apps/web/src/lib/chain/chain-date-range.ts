import {
  addCalendarDays,
  calendarDateInTimezone,
  daysBetweenInclusive,
  RESTAURANT_TIMEZONE_DEFAULT,
} from '@/lib/zoned-time';

export const CHAIN_RANGE_PRESETS = ['today', 'yesterday', '7d', 'month'] as const;
export type ChainRangePreset = (typeof CHAIN_RANGE_PRESETS)[number];
export type ChainDateRange =
  | { range: ChainRangePreset }
  | { range: 'custom'; from: string; to: string };
export type ChainDateWindow = { from: string; to: string };

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(value: string | null): value is string {
  if (!value || !ISO_DATE_RE.test(value)) return false;
  const d = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Sole preset -> calendar dates conversion, always in the store's own timezone. */
export function resolveChainDateRange(
  range: ChainDateRange,
  timeZone: string,
  now: Date,
): ChainDateWindow {
  if (range.range === 'custom') return { from: range.from, to: range.to };
  const today = calendarDateInTimezone(now, timeZone);
  switch (range.range) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday': {
      const day = addCalendarDays(today, -1);
      return { from: day, to: day };
    }
    case '7d':
      return { from: addCalendarDays(today, -6), to: today };
    case 'month':
      return { from: `${today.slice(0, 8)}01`, to: today };
  }
}

/** Parse `range` / `from` / `to` query params; null = invalid. Missing `range` = last 7 days. */
export function parseChainDateRange(
  params: URLSearchParams,
  now: Date,
  options: { maxDays?: number } = {},
): ChainDateRange | null {
  const range = params.get('range') ?? '7d';
  const preset = CHAIN_RANGE_PRESETS.find((p) => p === range);
  if (preset) return { range: preset };
  if (range !== 'custom') return null;

  const from = params.get('from');
  const to = params.get('to');
  if (!isIsoDate(from) || !isIsoDate(to) || from > to) return null;
  if (to > calendarDateInTimezone(now, RESTAURANT_TIMEZONE_DEFAULT)) return null;
  if (options.maxDays && daysBetweenInclusive(from, to) > options.maxDays) return null;
  return { range: 'custom', from, to };
}
