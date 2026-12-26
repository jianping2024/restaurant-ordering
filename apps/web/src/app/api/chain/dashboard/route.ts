import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  parseChainDateRange,
  resolveChainDateRange,
  type ChainDateWindow,
} from '@/lib/chain/chain-date-range';
import {
  coveringWindow,
  inStoreWindow,
  loadChainDailyStats,
  loadChainDishRanking,
  loadChainOwnerStores,
  loadSessionChainOwner,
} from '@/lib/chain/chain-data';
import { addCalendarDays, calendarDateInTimezone, RESTAURANT_TIMEZONE_DEFAULT } from '@/lib/zoned-time';

export const dynamic = 'force-dynamic';


function rankingPeriodStart(today: string, period: 'month' | 'quarter' | 'year'): string {
  const [yStr, mStr] = today.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  if (period === 'year') return `${year}-01-01`;
  if (period === 'quarter') {
    const qStartMonth = Math.floor((month - 1) / 3) * 3 + 1;
    return `${year}-${String(qStartMonth).padStart(2, '0')}-01`;
  }
  return `${year}-${String(month).padStart(2, '0')}-01`;
}

export async function GET(req: Request) {
  try {
    return await loadDashboard(req);
  } catch (err) {
    console.error('[chain/dashboard]', err instanceof Error ? err.message : err);
    return NextResponse.json({ error: 'query_failed' }, { status: 500 });
  }
}

async function loadDashboard(req: Request): Promise<NextResponse> {
  const admin = createAdminClient();
  const session = await loadSessionChainOwner(admin);
  if (!session.ok) {
    return NextResponse.json({ error: session.error }, { status: session.status });
  }
  const owner = {
    displayName: session.owner.displayName,
    loginName: session.owner.loginName,
    email: session.email,
  };

  const url = new URL(req.url);
  const now = new Date();
  const range = parseChainDateRange(url.searchParams, now);
  if (!range) return NextResponse.json({ error: 'range_invalid' }, { status: 400 });

  const stores = await loadChainOwnerStores(admin, session.owner.userId);
  if (stores.length === 0) {
    return NextResponse.json({
      owner,
      stores: [],
      dailyStats: [],
      tableSessions: [],
      dishRanking: [],
      abnormalOperations: [],
    });
  }

  const requestedStoreId = url.searchParams.get('storeId');
  const rankingPeriodRaw = url.searchParams.get('rankingPeriod');
  const rankingPeriod: 'month' | 'quarter' | 'year' =
    rankingPeriodRaw === 'quarter' || rankingPeriodRaw === 'year' ? rankingPeriodRaw : 'month';

  const activeStore = stores.find((s) => s.id === requestedStoreId);
  const scopedStores = activeStore ? [activeStore] : stores;
  const scopedIds = scopedStores.map((s) => s.id);
  const windows = new Map<string, ChainDateWindow>(
    stores.map((s) => [s.id, resolveChainDateRange(range, s.timezone, now)]),
  );
  const { from: startDate, to: endDate } = coveringWindow(windows);

  const today = calendarDateInTimezone(now, RESTAURANT_TIMEZONE_DEFAULT);
  const rankingStart = rankingPeriodStart(today, rankingPeriod);

  const [dailyStats, sessionsRes, dishRanking] = await Promise.all([
    loadChainDailyStats(admin, windows),
    admin
      .from('chain_synced_table_sessions')
      .select(
        'restaurant_id, source_session_id, business_date, display_name, ordering_channel, opened_at, closed_at, adult_count, child_count, payable_amount, discount_amount, payment_method, payment_breakdown, operator_name, items, synced_at',
      )
      .in('restaurant_id', scopedIds)
      .gte('business_date', startDate)
      .lte('business_date', endDate)
      .order('closed_at', { ascending: false })
      .limit(500),
    loadChainDishRanking(admin, scopedIds, { from: rankingStart, to: today }),
  ]);

  if (sessionsRes.error) {
    return NextResponse.json(
      { error: 'query_failed', detail: sessionsRes.error.message },
      { status: 500 },
    );
  }

  const storeNameById = new Map(stores.map((s) => [s.id, s.name]));
  const storeTimezoneById = new Map(stores.map((s) => [s.id, s.timezone]));
  const onPremScopedIds = scopedStores.filter((s) => s.deploymentMode === 'on_prem').map((s) => s.id);
  const cloudScopedIds = scopedStores.filter((s) => s.deploymentMode === 'cloud').map((s) => s.id);

  const abnormalQueryStartIso = `${addCalendarDays(startDate, -1)}T00:00:00Z`;
  const abnormalQueryEndIso = `${addCalendarDays(endDate, 1)}T23:59:59Z`;

  const [syncedAbnormalRes, cloudAbnormalRes] = await Promise.all([
    onPremScopedIds.length > 0
      ? admin
          .from('chain_synced_abnormal_operations')
          .select(
            'restaurant_id, source_abnormal_id, source_session_id, business_date, type, risk_level, status, table_name, operator_name, operator_role, amount_impact, reason, reason_detail, before_data, after_data, owner_note, confirmed_at, occurred_at, synced_at',
          )
          .in('restaurant_id', onPremScopedIds)
          .gte('business_date', startDate)
          .lte('business_date', endDate)
          .order('occurred_at', { ascending: false })
          .limit(500)
      : Promise.resolve({ data: [], error: null }),
    cloudScopedIds.length > 0
      ? admin
          .from('abnormal_operations')
          .select(
            'id, restaurant_id, session_id, type, risk_level, status, table_name, operator_name, operator_role, amount_impact, reason, reason_detail, before_data, after_data, owner_note, confirmed_at, created_at',
          )
          .in('restaurant_id', cloudScopedIds)
          .gte('created_at', abnormalQueryStartIso)
          .lte('created_at', abnormalQueryEndIso)
          .order('created_at', { ascending: false })
          .limit(500)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (syncedAbnormalRes.error || cloudAbnormalRes.error) {
    return NextResponse.json(
      {
        error: 'abnormal_query_failed',
        detail: syncedAbnormalRes.error?.message || cloudAbnormalRes.error?.message,
      },
      { status: 500 },
    );
  }

  const abnormalOperations = [
    ...(syncedAbnormalRes.data ?? []).map((a) => ({
      id: `${a.restaurant_id}:${a.source_abnormal_id}`,
      storeId: a.restaurant_id,
      storeName: storeNameById.get(a.restaurant_id) ?? '门店',
      sessionKey: a.source_session_id ? `${a.restaurant_id}:${a.source_session_id}` : null,
      businessDate: a.business_date,
      type: a.type as 'DISCOUNT_APPLIED' | 'ITEM_DELETED' | 'UNPAID_TABLE_CLOSED' | 'GUEST_COUNT_REDUCED',
      riskLevel: a.risk_level as 'LOW' | 'MEDIUM' | 'HIGH',
      status: a.status as 'PENDING' | 'CONFIRMED' | 'IGNORED',
      tableName: a.table_name ?? null,
      operatorName: a.operator_name,
      operatorRole: a.operator_role,
      amountImpact: Number(a.amount_impact ?? 0),
      reason: a.reason,
      reasonDetail: a.reason_detail ?? null,
      beforeData:
        a.before_data && typeof a.before_data === 'object' && !Array.isArray(a.before_data)
          ? (a.before_data as Record<string, unknown>)
          : {},
      afterData:
        a.after_data && typeof a.after_data === 'object' && !Array.isArray(a.after_data)
          ? (a.after_data as Record<string, unknown>)
          : {},
      ownerNote: a.owner_note ?? null,
      confirmedAt: a.confirmed_at ?? null,
      occurredAt: a.occurred_at,
      syncedAt: a.synced_at as string | null,
    })),
    ...(cloudAbnormalRes.data ?? [])
      .map((a) => {
        const tz = storeTimezoneById.get(a.restaurant_id) ?? RESTAURANT_TIMEZONE_DEFAULT;
        const businessDate = calendarDateInTimezone(new Date(a.created_at), tz);
        return {
          id: `${a.restaurant_id}:${a.id}`,
          storeId: a.restaurant_id,
          storeName: storeNameById.get(a.restaurant_id) ?? '门店',
          sessionKey: a.session_id ? `${a.restaurant_id}:${a.session_id}` : null,
          businessDate,
          type: a.type as 'DISCOUNT_APPLIED' | 'ITEM_DELETED' | 'UNPAID_TABLE_CLOSED' | 'GUEST_COUNT_REDUCED',
          riskLevel: a.risk_level as 'LOW' | 'MEDIUM' | 'HIGH',
          status: a.status as 'PENDING' | 'CONFIRMED' | 'IGNORED',
          tableName: a.table_name ?? null,
          operatorName: a.operator_name,
          operatorRole: a.operator_role,
          amountImpact: Number(a.amount_impact ?? 0),
          reason: a.reason,
          reasonDetail: a.reason_detail ?? null,
          beforeData:
            a.before_data && typeof a.before_data === 'object' && !Array.isArray(a.before_data)
              ? (a.before_data as Record<string, unknown>)
              : {},
          afterData:
            a.after_data && typeof a.after_data === 'object' && !Array.isArray(a.after_data)
              ? (a.after_data as Record<string, unknown>)
              : {},
          ownerNote: a.owner_note ?? null,
          confirmedAt: a.confirmed_at ?? null,
          occurredAt: a.created_at,
          syncedAt: null as string | null,
        };
      }),
  ]
    .filter((a) => inStoreWindow(windows, a.storeId, a.businessDate))
    .sort((a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt))
    .slice(0, 500);

  return NextResponse.json({
    owner,
    stores,
    dailyStats,
    tableSessions: (sessionsRes.data ?? [])
      .filter((s) => inStoreWindow(windows, s.restaurant_id, s.business_date))
      .map((s) => ({
      id: `${s.restaurant_id}:${s.source_session_id}`,
      storeId: s.restaurant_id,
      storeName: storeNameById.get(s.restaurant_id) ?? '门店',
      businessDate: s.business_date,
      displayName: s.display_name,
      channel: s.ordering_channel as 'dine_in' | 'takeaway',
      openedAt: s.opened_at,
      closedAt: s.closed_at,
      adultCount: Number(s.adult_count ?? 0),
      childCount: Number(s.child_count ?? 0),
      payableAmount: Number(s.payable_amount ?? 0),
      discountAmount: Number(s.discount_amount ?? 0),
      paymentMethod: s.payment_method as 'MULTIBANCO' | 'CASH' | 'MIXED' | null,
      paymentBreakdown: Array.isArray(s.payment_breakdown) ? s.payment_breakdown : [],
      operatorName: s.operator_name,
      items: Array.isArray(s.items) ? s.items : [],
      syncedAt: s.synced_at,
    })),
    dishRanking,
    abnormalOperations,
  });
}
