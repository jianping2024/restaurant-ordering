import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AnalyticsRange,
  ValueOverviewResponse,
} from '@/lib/analytics/analytics.types';
import { ANALYTICS_DAILY_SCHEMA_VERSION } from '@/lib/analytics/analytics.types';
import {
  buildGrainTrends,
  computeRestaurantBusinessDayMetrics,
  ensureSealedClosedBusinessDays,
  fetchDailyRestaurantStats,
} from '@/lib/analytics/daily-stats';
import { resolveAnalyticsDateWindow } from '@/lib/analytics/date-window';
import {
  emptyValueOverviewTrends,
  isValueOverviewEmpty,
} from '@/lib/analytics/period-aggregate';
import { addCalendarDays } from '@/lib/zoned-time';

export type GetValueOverviewResult =
  | { ok: true; data: ValueOverviewResponse }
  | { ok: false; code: 'query_limit_exceeded' | 'query_failed'; message?: string };

/** Lazy-seal only recent closed days; older history is assumed already sealed from prior visits. */
export const ANALYTICS_SEAL_LOOKBACK_DAYS = 7;

/**
 * Value overview by grain (day/week/month/quarter/year).
 * Seals only restaurant-zone days that have closed sessions within the last 7 days;
 * never empty-calendar seals. Zero-activity days are not written.
 */
export async function getValueOverview(
  admin: SupabaseClient,
  restaurantId: string,
  range: AnalyticsRange,
  timeZone: string,
  now: Date = new Date(),
): Promise<GetValueOverviewResult> {
  const window = resolveAnalyticsDateWindow(range, timeZone, now);
  const historicalEnd =
    window.startDate < window.today
      ? addCalendarDays(window.today, -1)
      : window.startDate;

  const sealStartCandidate = addCalendarDays(window.today, -ANALYTICS_SEAL_LOOKBACK_DAYS);
  const sealStart =
    sealStartCandidate > window.startDate ? sealStartCandidate : window.startDate;

  const sealedEnsure = await ensureSealedClosedBusinessDays(
    admin,
    restaurantId,
    sealStart,
    historicalEnd,
    window.today,
    timeZone,
  );
  if (!sealedEnsure.ok) {
    return { ok: false, code: sealedEnsure.code, message: sealedEnsure.message };
  }

  const sealedResult =
    window.startDate < window.today
      ? await fetchDailyRestaurantStats(
          admin,
          restaurantId,
          window.startDate,
          historicalEnd,
        )
      : { ok: true as const, rows: [] };

  if (!sealedResult.ok) {
    return { ok: false, code: sealedResult.code, message: sealedResult.message };
  }

  const todayLive = await computeRestaurantBusinessDayMetrics(
    admin,
    restaurantId,
    window.today,
    timeZone,
  );
  if (!todayLive.ok) {
    return { ok: false, code: todayLive.code, message: todayLive.message };
  }

  const trends = buildGrainTrends(
    range,
    window.dateKeys,
    sealedResult.rows,
    todayLive.metrics,
    window.today,
  );

  if (isValueOverviewEmpty(trends)) {
    return {
      ok: true,
      data: {
        range,
        schemaVersion: ANALYTICS_DAILY_SCHEMA_VERSION,
        startDate: window.startDate,
        endDate: window.endDate,
        dayCount: Math.max(window.dateKeys.length, 1),
        ...emptyValueOverviewTrends(),
      },
    };
  }

  return {
    ok: true,
    data: {
      range,
      schemaVersion: ANALYTICS_DAILY_SCHEMA_VERSION,
      ...trends,
    },
  };
}
