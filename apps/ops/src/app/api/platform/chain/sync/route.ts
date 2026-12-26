import { NextResponse } from 'next/server';
import { normalizeChainSyncPayload } from '@mesa/shared';
import { authenticateOnPremInstallation } from '@/lib/license-control';
import { createAdminClient } from '@/lib/supabase/admin';

/**
 * On-prem store -> Central HQ batch sync receiver.
 * Auth = Bearer check-in credential (sole store identity, same as /api/platform/license/check-in).
 * All writes are idempotent UPSERTs scoped strictly to the authenticated restaurant_id.
 */
export async function POST(req: Request) {
  const authHeader = req.headers.get('authorization') || '';
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';

  const admin = createAdminClient();
  const auth = await authenticateOnPremInstallation(admin, bearer);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error, detail: auth.detail }, { status: auth.status });
  }

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const nowIso = new Date().toISOString();
  const parsed = normalizeChainSyncPayload(rawBody, nowIso);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }

  const { restaurantId, installationId } = auth;
  const { dailyStats, dishConsumption, tableSessions, abnormalOperations } = parsed.payload;

  if (dailyStats.length > 0) {
    const { error } = await admin.from('analytics_daily_restaurant_stats').upsert(
      dailyStats.map((d) => ({
        restaurant_id: restaurantId,
        business_date: d.businessDate,
        revenue: d.revenue,
        dine_in_revenue: d.dineInRevenue,
        takeaway_revenue: d.takeawayRevenue,
        adult_count: d.adultCount,
        child_count: d.childCount,
        customer_count: d.customerCount,
        qualifying_session_count: d.qualifyingSessionCount,
        sealed_at: d.sealedAt,
        computed_at: d.computedAt,
      })),
      { onConflict: 'restaurant_id,business_date' },
    );
    if (error) {
      return NextResponse.json({ error: 'upsert_daily_stats_failed', detail: error.message }, { status: 500 });
    }
  }

  if (dishConsumption.length > 0) {
    const { error } = await admin.from('analytics_daily_menu_item_consumption').upsert(
      dishConsumption.map((d) => ({
        restaurant_id: restaurantId,
        business_date: d.businessDate,
        menu_item_id: d.menuItemId,
        item_code: d.itemCode,
        name_pt: d.namePt,
        name_en: d.nameEn,
        name_zh: d.nameZh,
        consumed_quantity: d.consumedQuantity,
        amount: d.amount,
        sealed_at: d.sealedAt,
      })),
      { onConflict: 'restaurant_id,business_date,menu_item_id' },
    );
    if (error) {
      return NextResponse.json({ error: 'upsert_dishes_failed', detail: error.message }, { status: 500 });
    }
  }

  if (tableSessions.length > 0) {
    const { error } = await admin.from('chain_synced_table_sessions').upsert(
      tableSessions.map((s) => ({
        restaurant_id: restaurantId,
        source_session_id: s.sourceSessionId,
        business_date: s.businessDate,
        display_name: s.displayName,
        ordering_channel: s.orderingChannel,
        opened_at: s.openedAt,
        closed_at: s.closedAt,
        adult_count: s.adultCount,
        child_count: s.childCount,
        payable_amount: s.payableAmount,
        discount_amount: s.discountAmount,
        payment_method: s.paymentMethod,
        payment_breakdown: s.paymentBreakdown,
        operator_name: s.operatorName,
        items: s.items,
        synced_at: nowIso,
      })),
      { onConflict: 'restaurant_id,source_session_id' },
    );
    if (error) {
      return NextResponse.json({ error: 'upsert_sessions_failed', detail: error.message }, { status: 500 });
    }
  }

  if (abnormalOperations.length > 0) {
    const { error } = await admin.from('chain_synced_abnormal_operations').upsert(
      abnormalOperations.map((a) => ({
        restaurant_id: restaurantId,
        source_abnormal_id: a.sourceAbnormalId,
        source_session_id: a.sourceSessionId,
        business_date: a.businessDate,
        type: a.type,
        risk_level: a.riskLevel,
        status: a.status,
        table_name: a.tableName,
        operator_name: a.operatorName,
        operator_role: a.operatorRole,
        amount_impact: a.amountImpact,
        reason: a.reason,
        reason_detail: a.reasonDetail,
        before_data: a.beforeData,
        after_data: a.afterData,
        owner_note: a.ownerNote,
        confirmed_at: a.confirmedAt,
        occurred_at: a.occurredAt,
        synced_at: nowIso,
      })),
      { onConflict: 'restaurant_id,source_abnormal_id' },
    );
    if (error) {
      return NextResponse.json(
        { error: 'upsert_abnormal_ops_failed', detail: error.message },
        { status: 500 },
      );
    }
  }

  const { error: syncedAtError } = await admin
    .from('restaurant_installations')
    .update({ last_checkin_at: nowIso, last_chain_sync_at: nowIso })
    .eq('id', installationId);
  if (syncedAtError) {
    return NextResponse.json(
      { error: 'update_sync_time_failed', detail: syncedAtError.message },
      { status: 500 },
    );
  }

  return NextResponse.json({
    ok: true,
    restaurantId,
    synced: {
      dailyStats: dailyStats.length,
      dishConsumption: dishConsumption.length,
      tableSessions: tableSessions.length,
      abnormalOperations: abnormalOperations.length,
    },
    syncedAt: nowIso,
  });
}
