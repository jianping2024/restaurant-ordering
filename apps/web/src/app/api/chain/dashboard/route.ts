import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMPTY_DAY_MARKER = '__mesa_empty_day__';

function todayIso(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Lisbon',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function shiftDays(iso: string, deltaDays: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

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
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const admin = createAdminClient();
  const { data: ownerAccount, error: ownerErr } = await admin
    .from('chain_owner_accounts')
    .select('id, user_id, login_name, display_name, disabled_at')
    .eq('user_id', user.id)
    .maybeSingle();

  if (ownerErr) {
    return NextResponse.json({ error: 'owner_lookup_failed', detail: ownerErr.message }, { status: 500 });
  }
  if (!ownerAccount || ownerAccount.disabled_at) {
    return NextResponse.json({ error: 'not_chain_owner' }, { status: 403 });
  }

  const { data: bindingRows, error: bindErr } = await admin
    .from('chain_owner_restaurants')
    .select('restaurant_id')
    .eq('owner_user_id', user.id);

  if (bindErr) {
    return NextResponse.json({ error: 'bindings_failed', detail: bindErr.message }, { status: 500 });
  }

  const boundIds = (bindingRows ?? []).map((b) => b.restaurant_id);
  const today = todayIso();

  if (boundIds.length === 0) {
    return NextResponse.json({
      owner: {
        displayName: ownerAccount.display_name,
        loginName: ownerAccount.login_name ?? null,
        email: user.email ?? null,
      },
      today,
      stores: [],
      dailyStats: [],
      tableSessions: [],
      dishRanking: [],
    });
  }

  const url = new URL(req.url);
  const requestedStoreId = url.searchParams.get('storeId') || 'all';
  const startDateParam = url.searchParams.get('startDate') || '';
  const endDateParam = url.searchParams.get('endDate') || '';
  const rankingPeriodRaw = url.searchParams.get('rankingPeriod');
  const rankingPeriod: 'month' | 'quarter' | 'year' =
    rankingPeriodRaw === 'quarter' || rankingPeriodRaw === 'year' ? rankingPeriodRaw : 'month';

  const endDate = ISO_DATE_RE.test(endDateParam) ? endDateParam : today;
  const startDate = ISO_DATE_RE.test(startDateParam) ? startDateParam : shiftDays(endDate, -6);
  const scopedIds =
    requestedStoreId !== 'all' && boundIds.includes(requestedStoreId)
      ? [requestedStoreId]
      : boundIds;

  const rankingStart = rankingPeriodStart(today, rankingPeriod);

  const [restaurantsRes, installationsRes, dailyRes, sessionsRes, dishRes] = await Promise.all([
    admin
      .from('restaurants')
      .select('id, name, slug, deployment_mode')
      .in('id', boundIds)
      .order('name', { ascending: true }),
    admin
      .from('restaurant_installations')
      .select('restaurant_id, last_checkin_at')
      .in('restaurant_id', boundIds)
      .eq('status', 'claimed'),
    admin
      .from('analytics_daily_restaurant_stats')
      .select(
        'restaurant_id, business_date, revenue, dine_in_revenue, takeaway_revenue, adult_count, child_count, customer_count, qualifying_session_count',
      )
      .in('restaurant_id', boundIds)
      .gte('business_date', startDate)
      .lte('business_date', endDate)
      .order('business_date', { ascending: true }),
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
    admin
      .from('analytics_daily_menu_item_consumption')
      .select('restaurant_id, menu_item_id, item_code, name_pt, name_en, name_zh, consumed_quantity, amount')
      .in('restaurant_id', scopedIds)
      .gte('business_date', rankingStart)
      .lte('business_date', today),
  ]);

  if (
    restaurantsRes.error ||
    installationsRes.error ||
    dailyRes.error ||
    sessionsRes.error ||
    dishRes.error
  ) {
    return NextResponse.json(
      {
        error: 'query_failed',
        detail:
          restaurantsRes.error?.message ||
          installationsRes.error?.message ||
          dailyRes.error?.message ||
          sessionsRes.error?.message ||
          dishRes.error?.message,
      },
      { status: 500 },
    );
  }

  const lastCheckinByStore = new Map<string, string | null>();
  for (const inst of installationsRes.data ?? []) {
    lastCheckinByStore.set(inst.restaurant_id, inst.last_checkin_at ?? null);
  }

  const storeNameById = new Map<string, string>();
  const stores = (restaurantsRes.data ?? []).map((r) => {
    storeNameById.set(r.id, r.name);
    return {
      id: r.id,
      name: r.name,
      slug: r.slug,
      deploymentMode: r.deployment_mode as 'cloud' | 'on_prem',
      lastSyncedAt: lastCheckinByStore.get(r.id) ?? null,
    };
  });

  // Aggregate dish consumption over the ranking period
  const dishMap = new Map<
    string,
    { key: string; itemCode: string | null; nameZh: string | null; namePt: string; qty: number; amount: number }
  >();
  for (const d of dishRes.data ?? []) {
    if (d.menu_item_id === EMPTY_DAY_MARKER) continue;
    const key = `${d.item_code ?? ''}|${d.name_zh ?? ''}|${d.name_pt}`;
    const prev = dishMap.get(key) ?? {
      key,
      itemCode: d.item_code,
      nameZh: d.name_zh,
      namePt: d.name_pt,
      qty: 0,
      amount: 0,
    };
    prev.qty += Number(d.consumed_quantity ?? 0);
    prev.amount += Number(d.amount ?? 0);
    dishMap.set(key, prev);
  }

  const dishRanking = Array.from(dishMap.values())
    .sort((a, b) => b.qty - a.qty)
    .map((item, idx) => ({
      ...item,
      qty: Math.round(item.qty * 100) / 100,
      amount: Math.round(item.amount * 100) / 100,
      absoluteRank: idx + 1,
    }));

  return NextResponse.json({
    owner: {
      displayName: ownerAccount.display_name,
      loginName: ownerAccount.login_name ?? null,
      email: user.email ?? null,
    },
    today,
    stores,
    dailyStats: (dailyRes.data ?? []).map((d) => ({
      storeId: d.restaurant_id,
      businessDate: d.business_date,
      revenue: Number(d.revenue ?? 0),
      dineInRevenue: Number(d.dine_in_revenue ?? 0),
      takeawayRevenue: Number(d.takeaway_revenue ?? 0),
      adultCount: Number(d.adult_count ?? 0),
      childCount: Number(d.child_count ?? 0),
      customerCount: Number(d.customer_count ?? 0),
      sessionCount: Number(d.qualifying_session_count ?? 0),
    })),
    tableSessions: (sessionsRes.data ?? []).map((s) => ({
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
      paymentMethod: s.payment_method as 'MULTIBANCO' | 'CASH' | 'MIXED',
      paymentBreakdown: Array.isArray(s.payment_breakdown) ? s.payment_breakdown : [],
      operatorName: s.operator_name,
      items: Array.isArray(s.items) ? s.items : [],
      syncedAt: s.synced_at,
    })),
    dishRanking,
  });
}
