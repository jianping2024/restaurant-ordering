import { NextResponse } from 'next/server';
import type {
  ChainSyncAbnormalOperation,
  ChainSyncAbnormalRiskLevel,
  ChainSyncAbnormalStatus,
  ChainSyncAbnormalType,
  ChainSyncDailyStat,
  ChainSyncDishConsumption,
  ChainSyncPayload,
  ChainSyncPaymentMethod,
  ChainSyncPaymentPart,
  ChainSyncTableSession,
  ChainSyncTableSessionLine,
} from '@mesa/shared';
import { loadPlatformLicenseConfig } from '@/lib/license-platform-config';
import { createAdminClient } from '@/lib/supabase/admin';
import { verifyCronSecret } from '@/lib/verify-cron-secret';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function formatDateInTimezone(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function shiftIsoDate(iso: string, deltaDays: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function resolveDateWindow(req: Request, today: string): { fromDate: string; toDate: string } {
  const url = new URL(req.url);
  const fromParam = (url.searchParams.get('from') || '').trim();
  const toParam = (url.searchParams.get('to') || '').trim();

  if (ISO_DATE_RE.test(fromParam) && ISO_DATE_RE.test(toParam) && fromParam <= toParam) {
    // Clamp single request to max 31 days to keep batches small and fast.
    const maxTo = shiftIsoDate(fromParam, 30);
    return { fromDate: fromParam, toDate: toParam > maxTo ? maxTo : toParam };
  }

  const rawDays = Number(url.searchParams.get('days') || '3');
  const days = Number.isFinite(rawDays) ? Math.max(1, Math.min(31, Math.round(rawDays))) : 3;
  return { fromDate: shiftIsoDate(today, -(days - 1)), toDate: today };
}

type RawOrderItem = {
  id?: string;
  menu_item_id?: string;
  item_code?: string;
  kind?: string;
  name?: string;
  name_pt?: string;
  name_en?: string;
  name_zh?: string;
  quantity?: number;
  price?: number;
  unit_price?: number;
  adult_count?: number;
  child_count?: number;
  buffet_side?: string;
};

function extractSessionItemsAndGuests(orderRows: { items: unknown }[]): {
  items: ChainSyncTableSessionLine[];
  adultCount: number;
  childCount: number;
  dishRefs: {
    menuItemId: string;
    itemCode: string | null;
    namePt: string;
    nameEn: string | null;
    nameZh: string | null;
    qty: number;
    amount: number;
  }[];
} {
  const map = new Map<string, ChainSyncTableSessionLine>();
  const dishRefs: {
    menuItemId: string;
    itemCode: string | null;
    namePt: string;
    nameEn: string | null;
    nameZh: string | null;
    qty: number;
    amount: number;
  }[] = [];
  let adultCount = 0;
  let childCount = 0;

  for (const row of orderRows) {
    if (!Array.isArray(row.items)) continue;
    for (const raw of row.items as RawOrderItem[]) {
      if (!raw || typeof raw !== 'object') continue;
      const qty = Number(raw.quantity ?? 0);
      if (!Number.isFinite(qty) || qty <= 0) continue;
      const unitPrice = Number(raw.unit_price ?? raw.price ?? 0);
      const safeUnitPrice = Number.isFinite(unitPrice) ? unitPrice : 0;
      const lineAmount = Math.round(qty * safeUnitPrice * 100) / 100;
      const namePt = (raw.name_pt || raw.name || '').trim();
      const nameEn = raw.name_en?.trim() || null;
      const nameZh = raw.name_zh?.trim() || null;

      if (raw.kind === 'buffet_base') {
        if (typeof raw.adult_count === 'number' || typeof raw.child_count === 'number') {
          adultCount += Math.max(0, Math.round(Number(raw.adult_count ?? 0)));
          childCount += Math.max(0, Math.round(Number(raw.child_count ?? 0)));
        } else if (
          raw.buffet_side === 'child' ||
          /child|crian|儿童/i.test(`${namePt} ${nameEn ?? ''} ${nameZh ?? ''}`)
        ) {
          childCount += Math.round(qty);
        } else {
          adultCount += Math.round(qty);
        }
      } else if (raw.kind !== 'takeaway') {
        const menuItemId = (raw.menu_item_id || raw.id || namePt || nameZh || '').trim();
        if (menuItemId && (namePt || nameZh)) {
          dishRefs.push({
            menuItemId,
            itemCode: raw.item_code?.trim() || null,
            namePt: namePt || nameZh || '',
            nameEn,
            nameZh,
            qty,
            amount: lineAmount,
          });
        }
      }

      if (!namePt && !nameZh) continue;
      const key = `${namePt}|${nameZh ?? ''}|${safeUnitPrice}`;
      const prev = map.get(key);
      if (prev) {
        prev.qty += qty;
        prev.amount = Math.round((prev.amount + lineAmount) * 100) / 100;
      } else {
        map.set(key, {
          namePt: namePt || nameZh || '',
          nameEn,
          nameZh,
          qty,
          unitPrice: safeUnitPrice,
          amount: lineAmount,
        });
      }
    }
  }

  return { items: Array.from(map.values()), adultCount, childCount, dishRefs };
}

function summarizePayments(
  rows: { amount: number | string; payment_method: string | null; payment_lines: unknown }[],
): { method: ChainSyncPaymentMethod; breakdown: ChainSyncPaymentPart[]; total: number } {
  let cash = 0;
  let mb = 0;

  for (const row of rows) {
    const rowAmount = Number(row.amount ?? 0);
    if (!Number.isFinite(rowAmount) || rowAmount <= 0) continue;

    if (row.payment_method === 'MIXED' && Array.isArray(row.payment_lines)) {
      for (const line of row.payment_lines as { method?: string; amount?: number }[]) {
        const amt = Number(line?.amount ?? 0);
        if (!Number.isFinite(amt) || amt <= 0) continue;
        if (line?.method === 'CASH') cash += amt;
        else mb += amt;
      }
    } else if (row.payment_method === 'CASH') {
      cash += rowAmount;
    } else {
      mb += rowAmount;
    }
  }

  cash = Math.round(cash * 100) / 100;
  mb = Math.round(mb * 100) / 100;
  const breakdown: ChainSyncPaymentPart[] = [];
  if (mb > 0) breakdown.push({ method: 'MULTIBANCO', amount: mb });
  if (cash > 0) breakdown.push({ method: 'CASH', amount: cash });

  const method: ChainSyncPaymentMethod =
    cash > 0 && mb > 0 ? 'MIXED' : cash > 0 ? 'CASH' : 'MULTIBANCO';

  return { method, breakdown, total: Math.round((cash + mb) * 100) / 100 };
}

async function handleSync(req: Request) {
  if (!process.env.CRON_SECRET) {
    return NextResponse.json({ ok: false, error: 'cron_secret_not_configured' }, { status: 500 });
  }
  if (!verifyCronSecret(req)) {
    return NextResponse.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  }

  const platformConfig = loadPlatformLicenseConfig();
  if (!platformConfig) {
    return NextResponse.json({ ok: false, skipped: true, reason: 'no_platform_config' });
  }

  const admin = createAdminClient();
  const { data: restaurant, error: restError } = await admin
    .from('restaurants')
    .select('id, timezone')
    .eq('deployment_mode', 'on_prem')
    .limit(1)
    .maybeSingle();

  if (restError || !restaurant) {
    return NextResponse.json(
      { ok: false, skipped: true, reason: restError?.message || 'no_on_prem_restaurant' },
      { status: restError ? 500 : 200 },
    );
  }

  const timeZone = restaurant.timezone || 'Europe/Lisbon';
  const now = new Date();
  const nowIso = now.toISOString();
  const today = formatDateInTimezone(now, timeZone);
  const { fromDate, toDate } = resolveDateWindow(req, today);

  // Pad UTC bounds by ±1 day when querying closed_at, then filter strictly by local businessDate.
  const queryStartIso = `${shiftIsoDate(fromDate, -1)}T00:00:00Z`;
  const queryEndIso = `${shiftIsoDate(toDate, 1)}T23:59:59Z`;

  const [dailyRes, dishRes, sessionsRes, abnormalRes] = await Promise.all([
    admin
      .from('analytics_daily_restaurant_stats')
      .select(
        'business_date, revenue, dine_in_revenue, takeaway_revenue, adult_count, child_count, customer_count, qualifying_session_count, sealed_at, computed_at',
      )
      .eq('restaurant_id', restaurant.id)
      .gte('business_date', fromDate)
      .lte('business_date', toDate),
    admin
      .from('analytics_daily_menu_item_consumption')
      .select(
        'business_date, menu_item_id, item_code, name_pt, name_en, name_zh, consumed_quantity, amount, sealed_at',
      )
      .eq('restaurant_id', restaurant.id)
      .gte('business_date', fromDate)
      .lte('business_date', toDate),
    admin
      .from('table_sessions')
      .select(
        'id, ordering_channel, opened_at, closed_at, settled_payable_amount, opened_by_name, restaurant_tables(display_name)',
      )
      .eq('restaurant_id', restaurant.id)
      .eq('status', 'closed')
      .is('merge_into_session_id', null)
      .gte('closed_at', queryStartIso)
      .lte('closed_at', queryEndIso)
      .order('closed_at', { ascending: false })
      .limit(950),
    admin
      .from('abnormal_operations')
      .select(
        'id, session_id, type, risk_level, status, table_name, operator_name, operator_role, amount_impact, reason, reason_detail, before_data, after_data, owner_note, confirmed_at, created_at',
      )
      .eq('restaurant_id', restaurant.id)
      .gte('created_at', queryStartIso)
      .lte('created_at', queryEndIso)
      .order('created_at', { ascending: false })
      .limit(950),
  ]);

  if (dailyRes.error || dishRes.error || sessionsRes.error || abnormalRes.error) {
    return NextResponse.json(
      {
        ok: false,
        error: 'local_query_failed',
        detail:
          dailyRes.error?.message ||
          dishRes.error?.message ||
          sessionsRes.error?.message ||
          abnormalRes.error?.message,
      },
      { status: 500 },
    );
  }

  const closedSessions = (sessionsRes.data ?? []).filter((s) => {
    const bizDate = formatDateInTimezone(new Date(s.closed_at || s.opened_at), timeZone);
    return bizDate >= fromDate && bizDate <= toDate;
  });
  const sessionIds = closedSessions.map((s) => s.id);

  const ordersBySession = new Map<string, { items: unknown }[]>();
  const paymentsBySession = new Map<
    string,
    { amount: number | string; payment_method: string | null; payment_lines: unknown }[]
  >();

  if (sessionIds.length > 0) {
    const [ordersRes, paymentsRes] = await Promise.all([
      admin
        .from('orders')
        .select('session_id, items')
        .eq('restaurant_id', restaurant.id)
        .in('session_id', sessionIds),
      admin
        .from('session_collected_payments')
        .select('session_id, amount, payment_method, payment_lines')
        .eq('restaurant_id', restaurant.id)
        .in('session_id', sessionIds),
    ]);

    for (const o of ordersRes.data ?? []) {
      if (!o.session_id) continue;
      const list = ordersBySession.get(o.session_id) ?? [];
      list.push(o);
      ordersBySession.set(o.session_id, list);
    }

    for (const p of paymentsRes.data ?? []) {
      if (!p.session_id) continue;
      const list = paymentsBySession.get(p.session_id) ?? [];
      list.push(p);
      paymentsBySession.set(p.session_id, list);
    }
  }

  const dailyStats: ChainSyncDailyStat[] = (dailyRes.data ?? []).map((d) => ({
    businessDate: d.business_date,
    revenue: Number(d.revenue ?? 0),
    dineInRevenue: Number(d.dine_in_revenue ?? 0),
    takeawayRevenue: Number(d.takeaway_revenue ?? 0),
    adultCount: Number(d.adult_count ?? 0),
    childCount: Number(d.child_count ?? 0),
    customerCount: Number(d.customer_count ?? 0),
    qualifyingSessionCount: Number(d.qualifying_session_count ?? 0),
    sealedAt: d.sealed_at,
    computedAt: d.computed_at,
  }));

  const dishConsumption: ChainSyncDishConsumption[] = (dishRes.data ?? []).map((d) => ({
    businessDate: d.business_date,
    menuItemId: d.menu_item_id,
    itemCode: d.item_code,
    namePt: d.name_pt,
    nameEn: d.name_en,
    nameZh: d.name_zh,
    consumedQuantity: Number(d.consumed_quantity ?? 0),
    amount: Number(d.amount ?? 0),
    sealedAt: d.sealed_at,
  }));

  const sealedDailyDates = new Set(dailyStats.map((d) => d.businessDate));
  const sealedDishDates = new Set(dishConsumption.map((d) => d.businessDate));
  const liveTodayDishes = new Map<string, ChainSyncDishConsumption>();

  let liveTodayRevenue = 0;
  let liveTodayDineIn = 0;
  let liveTodayTakeaway = 0;
  let liveTodayAdults = 0;
  let liveTodayChildren = 0;
  let liveTodaySessions = 0;

  const tableSessions: ChainSyncTableSession[] = closedSessions.map((s) => {
    const joinedTable = Array.isArray(s.restaurant_tables)
      ? s.restaurant_tables[0]
      : s.restaurant_tables;
    const displayName =
      (joinedTable as { display_name?: string } | null)?.display_name || 'Table';
    const closedAt = s.closed_at || s.opened_at;
    const businessDate = formatDateInTimezone(new Date(closedAt), timeZone);
    const { items, adultCount, childCount, dishRefs } = extractSessionItemsAndGuests(
      ordersBySession.get(s.id) ?? [],
    );
    const paymentSummary = summarizePayments(paymentsBySession.get(s.id) ?? []);
    const payableAmount =
      s.settled_payable_amount != null
        ? Number(s.settled_payable_amount)
        : paymentSummary.total;
    const itemsTotal = items.reduce((sum, l) => sum + l.amount, 0);
    const discountAmount =
      itemsTotal > payableAmount ? Math.round((itemsTotal - payableAmount) * 100) / 100 : 0;
    const orderingChannel = s.ordering_channel === 'takeaway' ? 'takeaway' : 'dine_in';

    if (businessDate === today && toDate >= today && !sealedDailyDates.has(today)) {
      liveTodayRevenue += payableAmount;
      if (orderingChannel === 'takeaway') liveTodayTakeaway += payableAmount;
      else liveTodayDineIn += payableAmount;
      liveTodayAdults += adultCount;
      liveTodayChildren += childCount;
      liveTodaySessions += 1;
    }

    if (businessDate === today && toDate >= today && !sealedDishDates.has(today)) {
      for (const d of dishRefs) {
        const prev = liveTodayDishes.get(d.menuItemId);
        if (prev) {
          prev.consumedQuantity = Math.round((prev.consumedQuantity + d.qty) * 100) / 100;
          prev.amount = Math.round((prev.amount + d.amount) * 100) / 100;
        } else {
          liveTodayDishes.set(d.menuItemId, {
            businessDate: today,
            menuItemId: d.menuItemId,
            itemCode: d.itemCode,
            namePt: d.namePt,
            nameEn: d.nameEn,
            nameZh: d.nameZh,
            consumedQuantity: d.qty,
            amount: d.amount,
            sealedAt: nowIso,
          });
        }
      }
    }

    return {
      sourceSessionId: s.id,
      businessDate,
      displayName,
      orderingChannel,
      openedAt: s.opened_at,
      closedAt,
      adultCount,
      childCount,
      payableAmount,
      discountAmount,
      paymentMethod: paymentSummary.method,
      paymentBreakdown: paymentSummary.breakdown,
      operatorName: s.opened_by_name ?? null,
      items,
    };
  });

  // Synthesize live today stats if today is in range and not yet sealed overnight.
  if (toDate >= today && fromDate <= today && !sealedDailyDates.has(today) && liveTodaySessions > 0) {
    dailyStats.push({
      businessDate: today,
      revenue: Math.round(liveTodayRevenue * 100) / 100,
      dineInRevenue: Math.round(liveTodayDineIn * 100) / 100,
      takeawayRevenue: Math.round(liveTodayTakeaway * 100) / 100,
      adultCount: liveTodayAdults,
      childCount: liveTodayChildren,
      customerCount: liveTodayAdults + liveTodayChildren,
      qualifyingSessionCount: liveTodaySessions,
      sealedAt: nowIso,
      computedAt: nowIso,
    });
  }

  if (liveTodayDishes.size > 0) {
    dishConsumption.push(...Array.from(liveTodayDishes.values()));
  }

  const abnormalOperations: ChainSyncAbnormalOperation[] = (abnormalRes.data ?? [])
    .map((a) => {
      const businessDate = formatDateInTimezone(new Date(a.created_at), timeZone);
      return {
        sourceAbnormalId: a.id,
        sourceSessionId: a.session_id ?? null,
        businessDate,
        type: a.type as ChainSyncAbnormalType,
        riskLevel: a.risk_level as ChainSyncAbnormalRiskLevel,
        status: a.status as ChainSyncAbnormalStatus,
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
      };
    })
    .filter((a) => a.businessDate >= fromDate && a.businessDate <= toDate);

  const payload: ChainSyncPayload = {
    dailyStats,
    dishConsumption,
    tableSessions,
    abnormalOperations,
  };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    const res = await fetch(`${platformConfig.platformUrl}/api/platform/chain/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${platformConfig.checkinCredential}`,
        'User-Agent': 'MesaChainSync/1.0',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    clearTimeout(timer);

    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      return NextResponse.json(
        { ok: false, error: 'central_rejected', status: res.status, detail: json },
        { status: 502 },
      );
    }

    return NextResponse.json({
      ok: true,
      fromDate,
      toDate,
      sent: {
        dailyStats: dailyStats.length,
        dishConsumption: dishConsumption.length,
        tableSessions: tableSessions.length,
        abnormalOperations: abnormalOperations.length,
      },
      central: json,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: 'central_unreachable',
        detail: err instanceof Error ? err.message : 'network_error',
      },
      { status: 503 },
    );
  }
}

export async function GET(req: Request) {
  return handleSync(req);
}

export async function POST(req: Request) {
  return handleSync(req);
}
