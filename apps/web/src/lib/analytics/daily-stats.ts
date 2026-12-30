import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  AnalyticsDailyRestaurantStatRow,
  AnalyticsRange,
  CustomerTrendPoint,
  RevenueTrendPoint,
} from '@/lib/analytics/analytics.types';
import type { AnalyticsQueryError } from '@/lib/analytics/analytics.repository';
import {
  ANALYTICS_FETCH_PAGE_SIZE,
  fetchClosedBusinessDays,
  fetchItemOrdersBySessionIds,
  groupOrdersBySession,
  withAnalyticsQueryTimeout,
  type AnalyticsItemOrder,
} from '@/lib/analytics/analytics.repository';
import {
  filterQualifyingClosedSessions,
  loadClosedSessionRevenueBundle,
  revenueTrendFromQualifying,
  type ClosedSessionRevenueBundle,
} from '@/lib/analytics/closed-session-revenue';
import { revenueByOrderingChannel } from '@/lib/analytics/revenue-ordering-channel';
import {
  loadPaidIndependentTakeawayOrders,
  mergeIndependentTakeawayItems,
  sumIndependentTakeawayRevenue,
} from '@/lib/analytics/independent-takeaway-revenue';
import { auditMoney } from '@/lib/audit/money';
import { buildCustomerTrend } from '@/lib/analytics/build-overview';
import {
  aggregateMenuItemsFromOrders,
  rankMenuItemAggs,
  type MenuItemAgg,
} from '@/lib/analytics/aggregate-items';
import {
  replaceDailyMenuItemStats,
} from '@/lib/analytics/daily-menu-item-stats';
import {
  replaceDailyMenuItemConsumption,
  fetchSealedConsumptionBusinessDates,
} from '@/lib/analytics/daily-menu-item-consumption';
import {
  aggregateDailyPointsByGrain,
  hasBusinessActivity,
  toTrendSeries,
  trimLeadingEmptyPeriods,
  type DailyMetricPoint,
} from '@/lib/analytics/period-aggregate';
import { addCalendarDays, zonedDayStartUtcIso } from '@/lib/zoned-time';

export type DailyStatMetrics = {
  businessDate: string;
  revenue: number;
  /** Portion of revenue from dine_in sessions (legacy → all in dine_in). */
  dineInRevenue: number;
  /** Portion of revenue from takeaway sessions. */
  takeawayRevenue: number;
  adultCount: number;
  childCount: number;
  customerCount: number;
  qualifyingSessionCount: number;
};

export const DAILY_TOP_MENU_ITEM_LIMIT = 10;

function metricsFromTrends(
  businessDate: string,
  revenueTrend: RevenueTrendPoint[],
  customerTrend: CustomerTrendPoint[],
  qualifyingSessionCount: number,
  channelSplit: { dine_in: number; takeaway: number },
): DailyStatMetrics {
  const revenue = revenueTrend[0]?.revenue ?? 0;
  const customer = customerTrend[0];
  return {
    businessDate,
    revenue,
    dineInRevenue: channelSplit.dine_in,
    takeawayRevenue: channelSplit.takeaway,
    adultCount: customer?.adultCount ?? 0,
    childCount: customer?.childCount ?? 0,
    customerCount: customer?.customerCount ?? 0,
    qualifyingSessionCount,
  };
}

/** Compute one restaurant-zone business day from source tables (same qualifying/revenue/guest/top rules). */
type RestaurantBusinessDay = {
  metrics: DailyStatMetrics;
  topItems: MenuItemAgg[];
  allItems: MenuItemAgg[];
  /** The rows every figure above was computed from. */
  bundle: ClosedSessionRevenueBundle;
  itemOrdersBySession: Map<string, AnalyticsItemOrder[]>;
};

export async function computeRestaurantBusinessDayMetrics(
  admin: SupabaseClient,
  restaurantId: string,
  businessDate: string,
  timeZone: string,
): Promise<
  | ({ ok: true } & RestaurantBusinessDay)
  | AnalyticsQueryError
> {
  const startUtc = zonedDayStartUtcIso(businessDate, timeZone);
  const endExclusiveUtc = zonedDayStartUtcIso(addCalendarDays(businessDate, 1), timeZone);
  const dateKeys = [businessDate];

  const [bundleResult, paidTakeawayRows] = await Promise.all([
    loadClosedSessionRevenueBundle(admin, restaurantId, startUtc, endExclusiveUtc),
    loadPaidIndependentTakeawayOrders(admin, restaurantId, startUtc, endExclusiveUtc),
  ]);
  if (!bundleResult.ok) {
    return bundleResult;
  }

  const independentTakeawayRevenue = sumIndependentTakeawayRevenue(paidTakeawayRows);
  const { bundle } = bundleResult;
  const qualifying = filterQualifyingClosedSessions(
    bundle.sessions,
    bundle.ordersBySession,
    bundle.splitsBySession,
  );
  const revenueTrend = revenueTrendFromQualifying(dateKeys, timeZone, bundle, qualifying);
  const channelSplit = revenueByOrderingChannel(bundle, qualifying, {
    dateKey: businessDate,
    timeZone,
  });
  const combinedTakeawayRevenue = auditMoney(channelSplit.takeaway + independentTakeawayRevenue);
  const combinedRevenueTrend =
    independentTakeawayRevenue > 0
      ? revenueTrend.map((point) =>
          point.date === businessDate
            ? { ...point, revenue: auditMoney(point.revenue + independentTakeawayRevenue) }
            : point,
        )
      : revenueTrend;

  if (qualifying.length === 0) {
    const takeawayItemsMap = new Map<string, MenuItemAgg>();
    mergeIndependentTakeawayItems(takeawayItemsMap, paidTakeawayRows);
    return {
      ok: true,
      metrics: metricsFromTrends(businessDate, combinedRevenueTrend, [], 0, {
        dine_in: 0,
        takeaway: combinedTakeawayRevenue,
      }),
      topItems: rankMenuItemAggs(takeawayItemsMap, DAILY_TOP_MENU_ITEM_LIMIT),
      allItems: Array.from(takeawayItemsMap.values()),
      bundle,
      itemOrdersBySession: new Map(),
    };
  }

  const itemOrdersResult = await fetchItemOrdersBySessionIds(
    admin,
    restaurantId,
    qualifying.map((session) => session.id),
  );
  if (!itemOrdersResult.ok) {
    return itemOrdersResult;
  }

  const ordersBySession = groupOrdersBySession(itemOrdersResult.rows);
  const customerTrend = buildCustomerTrend(dateKeys, timeZone, qualifying, ordersBySession);
  const allMap = aggregateMenuItemsFromOrders(
    itemOrdersResult.rows.map((order) => ({
      status: order.status,
      items: order.items || [],
    })),
  );
  mergeIndependentTakeawayItems(allMap, paidTakeawayRows);
  const allItems = Array.from(allMap.values());
  const topItems = rankMenuItemAggs(allMap, DAILY_TOP_MENU_ITEM_LIMIT);

  return {
    ok: true,
    metrics: metricsFromTrends(
      businessDate,
      combinedRevenueTrend,
      customerTrend,
      qualifying.length,
      {
        dine_in: channelSplit.dine_in,
        takeaway: combinedTakeawayRevenue,
      },
    ),
    topItems,
    allItems,
    bundle,
    itemOrdersBySession: ordersBySession,
  };
}

export async function upsertDailyRestaurantStat(
  admin: SupabaseClient,
  restaurantId: string,
  metrics: DailyStatMetrics,
): Promise<{ ok: true } | AnalyticsQueryError> {
  const nowIso = new Date().toISOString();
  const row = {
    restaurant_id: restaurantId,
    business_date: metrics.businessDate,
    revenue: metrics.revenue,
    dine_in_revenue: metrics.dineInRevenue,
    takeaway_revenue: metrics.takeawayRevenue,
    adult_count: metrics.adultCount,
    child_count: metrics.childCount,
    customer_count: metrics.customerCount,
    qualifying_session_count: metrics.qualifyingSessionCount,
    sealed_at: nowIso,
    computed_at: nowIso,
  };

  const { error } = await admin.from('analytics_daily_restaurant_stats').upsert(row, {
    onConflict: 'restaurant_id,business_date',
  });

  if (error) {
    return { ok: false, code: 'query_failed', message: error.message };
  }
  return { ok: true };
}

/**
 * Seal one restaurant-zone day that had closed sessions (restaurant metrics + top menu items).
 * No-op insert when metrics have no business activity (hard rule: no zero rows).
 */
export async function sealRestaurantBusinessDay(
  admin: SupabaseClient,
  restaurantId: string,
  businessDate: string,
  timeZone: string,
): Promise<
  | ({ ok: true; written: boolean } & RestaurantBusinessDay)
  | AnalyticsQueryError
> {
  const computed = await computeRestaurantBusinessDayMetrics(admin, restaurantId, businessDate, timeZone);
  if (!computed.ok) {
    return computed;
  }
  if (
    !hasBusinessActivity({
      revenue: computed.metrics.revenue,
      customerCount: computed.metrics.customerCount,
    })
  ) {
    return { ...computed, written: false };
  }
  const written = await upsertDailyRestaurantStat(admin, restaurantId, computed.metrics);
  if (!written.ok) {
    return written;
  }
  const topWritten = await replaceDailyMenuItemStats(
    admin,
    restaurantId,
    businessDate,
    computed.topItems,
  );
  if (!topWritten.ok) {
    return topWritten;
  }
  const consumptionWritten = await replaceDailyMenuItemConsumption(
    admin,
    restaurantId,
    businessDate,
    computed.allItems,
  );
  if (!consumptionWritten.ok) {
    return consumptionWritten;
  }
  return { ...computed, written: true };
}

export async function fetchDailyRestaurantStats(
  admin: SupabaseClient,
  restaurantId: string,
  startDate: string,
  endDateInclusive: string,
): Promise<{ ok: true; rows: AnalyticsDailyRestaurantStatRow[] } | AnalyticsQueryError> {
  try {
    const rows: AnalyticsDailyRestaurantStatRow[] = [];
    let from = 0;
    for (;;) {
      const to = from + ANALYTICS_FETCH_PAGE_SIZE - 1;
      const { data, error } = (await withAnalyticsQueryTimeout(
        admin
          .from('analytics_daily_restaurant_stats')
          .select(
            'restaurant_id, business_date, revenue, adult_count, child_count, customer_count, qualifying_session_count, sealed_at, computed_at',
          )
          .eq('restaurant_id', restaurantId)
          .gte('business_date', startDate)
          .lte('business_date', endDateInclusive)
          .order('business_date', { ascending: true })
          .range(from, to),
      )) as {
        data: AnalyticsDailyRestaurantStatRow[] | null;
        error: { message: string } | null;
      };

      if (error) {
        return { ok: false, code: 'query_failed', message: error.message };
      }
      const page = data || [];
      rows.push(...page);
      if (page.length < ANALYTICS_FETCH_PAGE_SIZE) break;
      from += ANALYTICS_FETCH_PAGE_SIZE;
    }
    return { ok: true, rows };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'query_failed';
    if (message === 'analytics_query_timeout') {
      return { ok: false, code: 'query_limit_exceeded' };
    }
    return { ok: false, code: 'query_failed', message };
  }
}

/**
 * Seal only restaurant-zone days that have closed sessions in [startDate, endDate] ∩ before today.
 * Never iterates empty calendar days.
 */
export async function ensureSealedClosedBusinessDays(
  admin: SupabaseClient,
  restaurantId: string,
  startDate: string,
  endDateInclusive: string,
  today: string,
  timeZone: string,
): Promise<{ ok: true } | AnalyticsQueryError> {
  const sealEnd = endDateInclusive < today ? endDateInclusive : addCalendarDays(today, -1);
  if (startDate > sealEnd) {
    return { ok: true };
  }

  const startUtc = zonedDayStartUtcIso(startDate, timeZone);
  const endExclusiveUtc = zonedDayStartUtcIso(addCalendarDays(sealEnd, 1), timeZone);
  const closedDays = await fetchClosedBusinessDays(
    admin,
    restaurantId,
    startUtc,
    endExclusiveUtc,
    timeZone,
  );
  if (!closedDays.ok) {
    return closedDays;
  }

  const existing = await fetchDailyRestaurantStats(admin, restaurantId, startDate, sealEnd);
  if (!existing.ok) {
    return existing;
  }
  const sealedAt = new Map(existing.rows.map((row) => [row.business_date, row.sealed_at]));

  const toSeal = closedDays.days
    .filter(({ date, lastClosedAt }) => {
      const sealed = sealedAt.get(date);
      return (
        date >= startDate &&
        date <= sealEnd &&
        (!sealed || Date.parse(sealed) < Date.parse(lastClosedAt))
      );
    })
    .map(({ date }) => date);

  const concurrency = 4;
  for (let i = 0; i < toSeal.length; i += concurrency) {
    const batch = toSeal.slice(i, i + concurrency);
    const results = await Promise.all(
      batch.map((day) => sealRestaurantBusinessDay(admin, restaurantId, day, timeZone)),
    );
    for (const result of results) {
      if (!result.ok) {
        return result;
      }
    }
  }

  return { ok: true };
}

/**
 * Backfill full-day consumption for days that already have restaurant stats
 * but predate analytics_daily_menu_item_consumption (schema v4).
 */
export async function ensureMenuItemConsumptionSealed(
  admin: SupabaseClient,
  restaurantId: string,
  startDate: string,
  endDateInclusive: string,
  today: string,
  timeZone: string,
): Promise<{ ok: true } | AnalyticsQueryError> {
  const sealEnd = endDateInclusive < today ? endDateInclusive : addCalendarDays(today, -1);
  if (startDate > sealEnd) {
    return { ok: true };
  }

  const existing = await fetchDailyRestaurantStats(admin, restaurantId, startDate, sealEnd);
  if (!existing.ok) {
    return existing;
  }
  if (existing.rows.length === 0) {
    return { ok: true };
  }

  const consumptionDates = await fetchSealedConsumptionBusinessDates(
    admin,
    restaurantId,
    startDate,
    sealEnd,
  );
  if (!consumptionDates.ok) {
    return consumptionDates;
  }
  const have = new Set(consumptionDates.dates);

  const toSeal = existing.rows
    .map((row) => row.business_date)
    .filter((day) => day >= startDate && day <= sealEnd && day < today && !have.has(day));

  const concurrency = 4;
  for (let i = 0; i < toSeal.length; i += concurrency) {
    const batch = toSeal.slice(i, i + concurrency);
    const results = await Promise.all(
      batch.map((day) => sealRestaurantBusinessDay(admin, restaurantId, day, timeZone)),
    );
    for (const result of results) {
      if (!result.ok) {
        return result;
      }
    }
  }

  return { ok: true };
}

export function dailyPointsFromRows(
  dateKeys: string[],
  rows: AnalyticsDailyRestaurantStatRow[],
  todayLive: DailyStatMetrics | null,
  today: string,
): DailyMetricPoint[] {
  const byDate = new Map(rows.map((row) => [row.business_date, row]));
  const points: DailyMetricPoint[] = [];

  for (const date of dateKeys) {
    if (date === today && todayLive) {
      points.push({
        date,
        revenue: todayLive.revenue,
        adultCount: todayLive.adultCount,
        childCount: todayLive.childCount,
        customerCount: todayLive.customerCount,
      });
      continue;
    }

    const row = byDate.get(date);
    const adultCount = row ? Number(row.adult_count) || 0 : 0;
    const childCount = row ? Number(row.child_count) || 0 : 0;
    points.push({
      date,
      revenue: row ? Number(row.revenue) || 0 : 0,
      adultCount,
      childCount,
      customerCount: row ? Number(row.customer_count) || adultCount + childCount : 0,
    });
  }

  return points;
}

type GrainTrendOverview = {
  startDate: string;
  endDate: string;
  dayCount: number;
  revenueTrend: RevenueTrendPoint[];
  customerTrend: CustomerTrendPoint[];
};

export function buildGrainTrends(
  grain: AnalyticsRange,
  dateKeys: string[],
  rows: AnalyticsDailyRestaurantStatRow[],
  todayLive: DailyStatMetrics | null,
  today: string,
): GrainTrendOverview {
  const daily = dailyPointsFromRows(dateKeys, rows, todayLive, today);
  const fallbackStart = dateKeys[0] ?? today;
  const endDate = dateKeys[dateKeys.length - 1] ?? today;
  const firstActiveIdx = grain === 'day' ? 0 : daily.findIndex((point) => hasBusinessActivity(point));
  const activeDailySpan =
    firstActiveIdx >= 0 ? daily.slice(firstActiveIdx) : daily;
  const startDate = activeDailySpan[0]?.date ?? fallbackStart;
  const dayCount = Math.max(activeDailySpan.length, 1);

  const aggregated = aggregateDailyPointsByGrain(daily, grain);
  const trimmed = trimLeadingEmptyPeriods(aggregated, grain);
  return {
    startDate,
    endDate,
    dayCount,
    ...toTrendSeries(trimmed),
  };
}
