import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  parseChainDateRange,
  resolveChainDateRange,
  type ChainDateWindow,
} from '@/lib/chain/chain-date-range';
import {
  loadChainAbnormals,
  loadChainBills,
  loadChainDailyStats,
  loadChainDishRanking,
  loadChainLedgerTotals,
  loadChainOwnerStores,
  loadSessionChainOwner,
} from '@/lib/chain/chain-data';
import {
  CHAIN_DASHBOARD_LIST_LIMIT,
  toChainDashboardAbnormal,
  toChainDashboardBill,
} from '@/lib/chain/chain-ledger';
import { calendarDateInTimezone } from '@/lib/zoned-time';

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
      ledgerTotals: [],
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
  const scopedWindows = new Map(scopedIds.map((id) => [id, windows.get(id)!]));
  const rankingWindows = new Map<string, ChainDateWindow>(
    scopedStores.map((s) => {
      const today = calendarDateInTimezone(now, s.timezone);
      return [s.id, { from: rankingPeriodStart(today, rankingPeriod), to: today }];
    }),
  );
  const page = { limit: CHAIN_DASHBOARD_LIST_LIMIT };

  const [dailyStats, bills, abnormals, ledgerTotals, dishRanking] = await Promise.all([
    loadChainDailyStats(admin, windows),
    loadChainBills(admin, scopedWindows, page),
    loadChainAbnormals(admin, scopedWindows, page),
    loadChainLedgerTotals(admin, scopedWindows),
    loadChainDishRanking(admin, rankingWindows),
  ]);

  const storeName = new Map(stores.map((s) => [s.id, s.name]));
  return NextResponse.json({
    owner,
    stores,
    dailyStats,
    ledgerTotals,
    tableSessions: bills.map((b) => toChainDashboardBill(b, storeName.get(b.restaurant_id)!)),
    dishRanking,
    abnormalOperations: abnormals.map((a) =>
      toChainDashboardAbnormal(a, storeName.get(a.restaurant_id)!),
    ),
  });
}
