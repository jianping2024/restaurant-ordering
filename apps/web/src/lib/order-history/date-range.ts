import { addCalendarDays, calendarDateInTimezone, zonedDayStartUtcIso } from '@/lib/zoned-time';

export type OrderHistoryClosedRange = {
  closedFrom: string;
  closedTo: string;
};

/**
 * Sole browse window for order-history list: restaurant-zone calendar today only.
 * List SSR / API / client reload all use this — no multi-day picker path.
 */
export function defaultOrderHistoryClosedRange(
  timeZone: string,
  now: Date = new Date(),
): OrderHistoryClosedRange {
  const today = calendarDateInTimezone(now, timeZone);
  return {
    closedFrom: today,
    closedTo: today,
  };
}

/** Restaurant-zone calendar day bounds for Postgres filters on `closed_at` / `occurred_at`. */
export function orderHistoryDayStartIso(dateKey: string, timeZone: string): string {
  return zonedDayStartUtcIso(dateKey, timeZone);
}

export function orderHistoryDayEndIso(dateKey: string, timeZone: string): string {
  return new Date(Date.parse(zonedDayStartUtcIso(addCalendarDays(dateKey, 1), timeZone)) - 1).toISOString();
}
