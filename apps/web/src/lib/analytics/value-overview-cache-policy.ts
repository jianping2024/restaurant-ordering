import type { AnalyticsRange } from '@/lib/analytics/analytics.types';
import { calendarDateInTimezone } from '@/lib/zoned-time';

/** Short TTL: repeated owner views within the restaurant-zone day reuse one overview. */
export const VALUE_OVERVIEW_REVALIDATE_SECONDS = 120;

export function valueOverviewCacheTag(restaurantId: string): string {
  return `value-overview:${restaurantId}`;
}

/** Cache partition: restaurant + range + restaurant-zone business day. */
export function valueOverviewBusinessDay(timeZone: string, now: Date = new Date()): string {
  return calendarDateInTimezone(now, timeZone);
}

export type ValueOverviewCacheKeyParts = {
  restaurantId: string;
  range: AnalyticsRange;
  businessDay: string;
};

export function valueOverviewCacheKeyParts(
  restaurantId: string,
  range: AnalyticsRange,
  timeZone: string,
  now: Date = new Date(),
): ValueOverviewCacheKeyParts {
  return {
    restaurantId,
    range,
    businessDay: valueOverviewBusinessDay(timeZone, now),
  };
}
