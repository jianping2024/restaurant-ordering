import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import type { ChainSyncAbnormalOperation, ChainSyncDay } from '@mesa/shared';
import {
  ANALYTICS_FETCH_PAGE_SIZE,
  chunkIds,
  fetchCollectedPaymentsBySessionIds,
  type AnalyticsQueryError,
} from '@/lib/analytics/analytics.repository';
import { filterQualifyingClosedSessions } from '@/lib/analytics/closed-session-revenue';
import {
  computeRestaurantBusinessDayMetrics,
  sealRestaurantBusinessDay,
} from '@/lib/analytics/daily-stats';
import { hasBusinessActivity } from '@/lib/analytics/period-aggregate';
import { sessionRevenue } from '@/lib/analytics/qualifying';
import { buildChainTableSession } from '@/lib/chain-sync/build-table-session';
import { groupCollectedPaymentsBySession } from '@/lib/checkout-settlement';
import { addCalendarDays, zonedDayStartUtcIso } from '@/lib/zoned-time';

function unwrap<T extends { ok: true }>(result: T | AnalyticsQueryError): T {
  if (!result.ok) throw new Error(result.message ?? result.code);
  return result;
}

type SessionLabel = {
  id: string;
  opened_by_name: string | null;
  merge_into_session_id: string | null;
  restaurant_tables: { display_name: string };
};

async function loadSessionLabels(
  admin: SupabaseClient,
  restaurantId: string,
  sessionIds: string[],
): Promise<SessionLabel[]> {
  const pages = await Promise.all(
    chunkIds(sessionIds).map(async (ids) => {
      const { data, error } = await admin
        .from('table_sessions')
        .select('id, opened_by_name, merge_into_session_id, restaurant_tables!inner(display_name)')
        .eq('restaurant_id', restaurantId)
        .in('id', ids);
      if (error) throw new Error(error.message);
      return data as unknown as SessionLabel[];
    }),
  );
  return pages.flat();
}

async function loadAbnormalOperations(
  admin: SupabaseClient,
  restaurantId: string,
  startUtc: string,
  endExclusiveUtc: string,
): Promise<ChainSyncAbnormalOperation[]> {
  const operations: ChainSyncAbnormalOperation[] = [];
  for (let from = 0; ; from += ANALYTICS_FETCH_PAGE_SIZE) {
    const { data, error } = await admin
      .from('abnormal_operations')
      .select(
        'id, session_id, type, risk_level, status, table_name, operator_name, operator_role, amount_impact, reason, reason_detail, before_data, after_data, owner_note, confirmed_at, created_at',
      )
      .eq('restaurant_id', restaurantId)
      .gte('created_at', startUtc)
      .lt('created_at', endExclusiveUtc)
      .order('id')
      .range(from, from + ANALYTICS_FETCH_PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    for (const row of data) {
      operations.push({
        sourceAbnormalId: row.id,
        sourceSessionId: row.session_id,
        type: row.type,
        riskLevel: row.risk_level,
        status: row.status,
        tableName: row.table_name,
        operatorName: row.operator_name,
        operatorRole: row.operator_role,
        amountImpact: Number(row.amount_impact ?? 0),
        reason: row.reason,
        reasonDetail: row.reason_detail,
        beforeData: row.before_data ?? {},
        afterData: row.after_data ?? {},
        ownerNote: row.owner_note,
        confirmedAt: row.confirmed_at,
        occurredAt: row.created_at,
      });
    }
    if (data.length < ANALYTICS_FETCH_PAGE_SIZE) return operations;
  }
}

/**
 * One complete business day for central, from the same calculation the store's own analytics shows
 * (a finished day is sealed on the way). Any failed query throws: never send a partial day.
 */
export async function loadChainSyncDay(
  admin: SupabaseClient,
  restaurantId: string,
  businessDate: string,
  timeZone: string,
  today: string,
): Promise<ChainSyncDay> {
  const sourceAt = new Date().toISOString();
  const compute =
    businessDate < today ? sealRestaurantBusinessDay : computeRestaurantBusinessDayMetrics;
  const day = unwrap(await compute(admin, restaurantId, businessDate, timeZone));
  const { sessions, ordersBySession, splitsBySession, forcedClosedSessionIds } = day.bundle;
  const sessionIds = sessions.map((session) => session.id);

  const [labels, payments, abnormalOperations] = await Promise.all([
    loadSessionLabels(admin, restaurantId, sessionIds),
    fetchCollectedPaymentsBySessionIds(admin, restaurantId, sessionIds).then(unwrap),
    loadAbnormalOperations(
      admin,
      restaurantId,
      zonedDayStartUtcIso(businessDate, timeZone),
      zonedDayStartUtcIso(addCalendarDays(businessDate, 1), timeZone),
    ),
  ]);

  const labelById = new Map(labels.map((label) => [label.id, label]));
  const paymentsBySession = groupCollectedPaymentsBySession(payments.rows);
  const revenueSessionIds = new Set(
    filterQualifyingClosedSessions(sessions, ordersBySession, splitsBySession)
      .filter((session) => !forcedClosedSessionIds.has(session.id))
      .map((session) => session.id),
  );

  const tableSessions = sessions.flatMap((session) => {
    const label = labelById.get(session.id);
    if (!label) throw new Error(`session ${session.id} has no table`);
    const revenue = revenueSessionIds.has(session.id)
      ? sessionRevenue(
          session.coupon_amount,
          ordersBySession.get(session.id) ?? [],
          splitsBySession.get(session.id) ?? [],
          true,
          session.settled_payable_amount,
        )
      : 0;
    // A merged table's bill lives on the table it was merged into.
    if (label.merge_into_session_id && revenue === 0) return [];
    return [
      buildChainTableSession({
        session,
        displayName: label.restaurant_tables.display_name,
        operatorName: label.opened_by_name,
        revenue,
        closedUnpaid: forcedClosedSessionIds.has(session.id),
        itemOrders: day.itemOrdersBySession.get(session.id) ?? [],
        payments: paymentsBySession.get(session.id) ?? [],
      }),
    ];
  });

  const { metrics } = day;
  const active = hasBusinessActivity(metrics);
  const dishes = active ? day.allItems : [];
  return {
    businessDate,
    sourceAt,
    stat: active
      ? {
          revenue: metrics.revenue,
          dineInRevenue: metrics.dineInRevenue,
          takeawayRevenue: metrics.takeawayRevenue,
          adultCount: metrics.adultCount,
          childCount: metrics.childCount,
          customerCount: metrics.customerCount,
          qualifyingSessionCount: metrics.qualifyingSessionCount,
        }
      : null,
    dishes: dishes.map((item) => ({
      menuItemId: item.itemId,
      itemCode: item.itemCode ?? null,
      namePt: item.namePt,
      nameEn: item.nameEn ?? null,
      nameZh: item.nameZh ?? null,
      consumedQuantity: item.consumedQuantity,
      amount: item.amount,
    })),
    tableSessions,
    abnormalOperations,
    control: {
      sessionCount: tableSessions.length,
      dishQuantity: dishes.reduce((sum, item) => sum + item.consumedQuantity, 0),
    },
  };
}
