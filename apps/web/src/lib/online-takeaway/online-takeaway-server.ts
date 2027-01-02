import 'server-only';

import { createHash, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { OrderItem } from '@/types';
import type { PremiumKey } from '@mesa/shared';
import { loadRestaurantProEntitledKeys, resolvePremiumGate } from '@/lib/premium/access';
import {
  normalizeRestaurantBusinessHours,
  type RestaurantBusinessHours,
  type RestaurantNextOpen,
} from '@/lib/restaurant-business-hours';
import { isOnPremInstallHost } from '@/lib/license-on-prem-host';
import { parseRestaurantTimeZone, type RestaurantTimeZone } from '@/lib/zoned-time';
import { loadCustomerMenuCatalog } from '@/lib/customer-menu-catalog';
import { filterMenuItemsForOrderingChannel, menuItemUnitPriceForChannel } from '@/lib/instore-takeaway';
import { ensureStaffCheckoutEntryForTable } from '@/lib/checkout-request-server';
import {
  parseBillSyncPaymentMethod,
  resolveCollectPaymentTender,
  type BillSyncPaymentMethod,
} from '@/lib/bill-sync-payload';
import { getCustomerMessages } from '@/lib/i18n/customer-messages';
import { enqueueCashDrawerOpen } from '@/lib/cash-drawer-enqueue';
import { buildOnlineTakeawayCollectionTicket } from '@/lib/checkout-invoice-ticket-server';
import { resolveCouponDiscounts, type CouponBillLine } from '@/lib/coupons/bill-coupons';
import type { CouponReward } from '@/lib/coupons/coupon-rules';
import { centsToEuros, eurosToCents } from '@/lib/money-allocation';
import { fetchInPostgrestChunks } from '@/lib/waiter-board-active-orders';
import { enqueueStationTicketsForOnlineTakeaway } from '@/lib/station-ticket-enqueue';
import {
  ONLINE_TAKEAWAY_PENDING_STATUSES,
  ONLINE_TAKEAWAY_STAFF_LIST_SELECT,
  formatOnlineTakeawayDailyLabel,
  isOnlineTakeawayOrderActive,
  isOnlineTakeawayOrderPending,
  isOnlineTakeawayOrderTerminal,
  isOnlineTakeawayReadyStatus,
  isOnlineTakeawayTrackingExpired,
  normalizeOnlineTakeawaySettings,
  onlineTakeawaySettingsToDbJson,
  resolveOnlineTakeawayWindowState,
  type FulfillmentType,
  type GuestOnlineTakeawayOrderView,
  type OnlineTakeawayDeliveryAddress,
  type OnlineTakeawayOrderItemSnapshot,
  type OnlineTakeawayOrderListItem,
  type OnlineTakeawayOrderRow,
  type OnlineTakeawaySettings,
} from '@/lib/online-takeaway/online-takeaway-rules';
import { validatePortugueseNif } from '@/lib/pt-nif';
import { isValidE164Phone } from '@/lib/phone-input';
import {
  isMenuItemServedInAvailability,
  resolveMenuTimeSlotId,
  resolveSessionMenuAvailabilityContext,
} from '@/lib/menu-time-slot';
import { loadMenuCalendarConfig, loadMenuTimeSlots } from '@/lib/menu-time-slot-server';

export const ONLINE_TAKEAWAY_PREMIUM_KEY: PremiumKey = 'online_takeaway';

/**
 * Sole guest online takeaway public link builder for dashboard settings:
 * on-prem hosts use `/order`; cloud multi-tenant uses `/{slug}/order`.
 */
export function buildOnlineTakeawayPublicLink(origin: string, slug: string): string {
  const path = isOnPremInstallHost() ? '/order' : `/${slug}/order`;
  return `${origin}${path}?src=google`;
}

export type OnlineTakeawayStore = {
  restaurantId: string;
  slug: string;
  name: string;
  address: string | null;
  phone: string | null;
  geoLatitude: number | null;
  geoLongitude: number | null;
  plan: string | null;
  pro_valid_until: string | null;
  license_valid_until: string | null;
  timeZone: RestaurantTimeZone;
  hours: RestaurantBusinessHours;
  settings: OnlineTakeawaySettings;
  onlinePaused: boolean;
};

export async function loadOnlineTakeawayStore(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<OnlineTakeawayStore | null> {
  const { data, error } = await admin
    .from('restaurants')
    .select(
      'id, slug, name, address, phone, geo_latitude, geo_longitude, plan, pro_valid_until, license_valid_until, timezone, business_hours, online_takeaway_settings, online_takeaway_paused',
    )
    .eq('id', restaurantId)
    .maybeSingle();
  if (error) throw new Error(`online takeaway store read failed: ${error.message}`);
  if (!data) return null;
  return {
    restaurantId: data.id as string,
    slug: data.slug as string,
    name: data.name as string,
    address: (data.address as string | null) ?? null,
    phone: (data.phone as string | null) ?? null,
    geoLatitude: typeof data.geo_latitude === 'number' ? data.geo_latitude : null,
    geoLongitude: typeof data.geo_longitude === 'number' ? data.geo_longitude : null,
    plan: (data.plan as string | null) ?? null,
    pro_valid_until: (data.pro_valid_until as string | null) ?? null,
    license_valid_until: (data.license_valid_until as string | null) ?? null,
    timeZone: parseRestaurantTimeZone(data.timezone),
    hours: normalizeRestaurantBusinessHours(data.business_hours),
    settings: normalizeOnlineTakeawaySettings(data.online_takeaway_settings),
    onlinePaused: data.online_takeaway_paused === true,
  };
}

export async function onlineTakeawayProEnabled(store: OnlineTakeawayStore): Promise<boolean> {
  const entitled = await loadRestaurantProEntitledKeys(store.restaurantId);
  return resolvePremiumGate(store, ONLINE_TAKEAWAY_PREMIUM_KEY, entitled).ok;
}

export type GuestOnlineTakeawayOpenGate =
  | { open: true; reason: 'ok'; cutoffTime: string; nextOpen: null }
  | {
      open: false;
      reason: 'paused' | 'pro_disabled' | 'disabled' | 'cutoff' | 'closed';
      cutoffTime: string | null;
      nextOpen: RestaurantNextOpen | null;
    };

export async function resolveGuestOnlineTakeawayOpen(
  store: OnlineTakeawayStore,
  now = new Date(),
): Promise<GuestOnlineTakeawayOpenGate> {
  if (!(await onlineTakeawayProEnabled(store))) {
    return { open: false, reason: 'pro_disabled', cutoffTime: null, nextOpen: null };
  }
  if (store.onlinePaused) {
    return { open: false, reason: 'paused', cutoffTime: null, nextOpen: null };
  }
  const windowState = resolveOnlineTakeawayWindowState(
    store.hours,
    store.timeZone,
    store.settings,
    now,
  );
  if (!windowState.open) {
    return {
      open: false,
      reason: windowState.reason,
      cutoffTime: windowState.cutoffTime,
      nextOpen: windowState.nextOpen,
    };
  }
  return { open: true, reason: 'ok', cutoffTime: windowState.cutoffTime, nextOpen: null };
}

export type GuestCartItemInput = {
  menuItemId: string;
  qty: number;
  selectedOptionIds?: string[];
  note?: string | null;
};

export type GuestOnlineTakeawaySubmitInput = {
  clientRequestId: string;
  fulfillmentType: FulfillmentType;
  pickupTimeMode: 'asap' | 'scheduled';
  pickupSlotTime: string | null;
  guestName: string;
  guestPhone: string;
  guestEmail: string | null;
  guestNif: string | null;
  guestLocale: 'pt' | 'en' | 'zh';
  guestNote: string | null;
  deliveryAddress: OnlineTakeawayDeliveryAddress | null;
  source: string | null;
  items: GuestCartItemInput[];
  couponId?: string | null;
  authenticatedCustomerId?: string | null;
};

function generateShortOrderCode(): string {
  const num = Math.floor(100 + Math.random() * 900);
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const letter = letters[Math.floor(Math.random() * letters.length)] ?? 'A';
  return `${letter}${num}`;
}

export type GuestOnlineTakeawaySubmitResult =
  | {
      ok: true;
      orderId: string;
      orderCode: string;
      trackingToken: string;
      paymentStatus: string;
    }
  | { ok: false; status: number; error: string };

export async function submitGuestOnlineTakeawayOrder(
  admin: SupabaseClient,
  restaurantId: string,
  input: GuestOnlineTakeawaySubmitInput,
): Promise<GuestOnlineTakeawaySubmitResult> {
  const store = await loadOnlineTakeawayStore(admin, restaurantId);
  if (!store) return { ok: false, status: 404, error: 'store_not_found' };

  const gate = await resolveGuestOnlineTakeawayOpen(store);
  if (!gate.open) {
    return { ok: false, status: 409, error: `online_takeaway_${gate.reason}` };
  }

  if (input.fulfillmentType !== 'pickup') {
    return { ok: false, status: 422, error: 'delivery_disabled' };
  }
  if (!store.settings.pickupEnabled) {
    return { ok: false, status: 422, error: 'pickup_disabled' };
  }

  if (!input.guestName.trim() || !isValidE164Phone(input.guestPhone)) {
    return { ok: false, status: 422, error: 'invalid_contact' };
  }
  if (input.guestNif && !validatePortugueseNif(input.guestNif)) {
    return { ok: false, status: 422, error: 'invalid_nif' };
  }
  if (!Array.isArray(input.items) || input.items.length === 0) {
    return { ok: false, status: 422, error: 'empty_cart' };
  }

  // Idempotency check
  const { data: existing } = await admin
    .from('online_takeaway_orders')
    .select('id, order_code, tracking_token, payment_status')
    .eq('restaurant_id', restaurantId)
    .eq('client_request_id', input.clientRequestId)
    .maybeSingle();
  if (existing) {
    return {
      ok: true,
      orderId: existing.id as string,
      orderCode: existing.order_code as string,
      trackingToken: existing.tracking_token as string,
      paymentStatus: existing.payment_status as string,
    };
  }

  // Authoritative server menu & pricing
  const [catalog, timeSlots, calendarConfig] = await Promise.all([
    loadCustomerMenuCatalog(restaurantId),
    loadMenuTimeSlots(admin, restaurantId),
    loadMenuCalendarConfig(admin, restaurantId),
  ]);
  const takeawayItems = filterMenuItemsForOrderingChannel(catalog.menuItems, 'takeaway');
  const itemById = new Map(takeawayItems.map((m) => [m.id, m]));
  const now = new Date();
  const activeTimeSlotId = resolveMenuTimeSlotId(timeSlots, now, store.timeZone);
  const availabilityCtx = resolveSessionMenuAvailabilityContext(
    timeSlots,
    null,
    now,
    store.timeZone,
    calendarConfig,
  );

  const snapshots: OnlineTakeawayOrderItemSnapshot[] = [];
  let subtotalEur = 0;

  for (const line of input.items) {
    const qty = Math.floor(Number(line.qty));
    if (!Number.isFinite(qty) || qty <= 0 || qty > 99) {
      return { ok: false, status: 422, error: 'invalid_qty' };
    }
    const item = itemById.get(line.menuItemId);
    if (!item || !item.available) {
      return { ok: false, status: 422, error: 'item_unavailable' };
    }
    if (!isMenuItemServedInAvailability({ item, availability: availabilityCtx, orderingChannel: 'takeaway' })) {
      return { ok: false, status: 422, error: 'item_off_time_slot' };
    }
    void activeTimeSlotId;

    const basePrice = menuItemUnitPriceForChannel({
      item,
      channel: 'takeaway',
      buffetId: null,
      buffetPrices: {},
    });
    const unitPriceEur = Number(basePrice.toFixed(2));
    const lineTotalEur = Number((unitPriceEur * qty).toFixed(2));
    subtotalEur = Number((subtotalEur + lineTotalEur).toFixed(2));

    const displayPt = item.name_pt || item.name_en || item.name_zh || '';
    snapshots.push({
      menuItemId: item.id,
      name: displayPt,
      namePt: item.name_pt || displayPt,
      nameEn: item.name_en || displayPt,
      nameZh: item.name_zh || displayPt,
      qty,
      unitPriceEur,
      lineTotalEur,
      vatRate: Number(item.vat_rate ?? 13),
      selectedChoices: [],
      note: line.note ? line.note.trim().slice(0, 160) : null,
    });
  }

  const packagingFeeEur = store.settings.packagingFeeEur;
  const orderCode = generateShortOrderCode();

  const couponId = input.couponId?.trim() || null;
  if (couponId) {
    if (!input.authenticatedCustomerId) {
      return { ok: false, status: 401, error: 'member_required' };
    }
    const { data: couponRow, error: couponErr } = await admin
      .from('coupons')
      .select('id, customer_id, status, reward_type, amount, reward_payload, valid_until')
      .eq('restaurant_id', restaurantId)
      .eq('id', couponId)
      .maybeSingle();
    if (couponErr || !couponRow || couponRow.customer_id !== input.authenticatedCustomerId) {
      return { ok: false, status: 409, error: 'coupon_unavailable' };
    }
    if (couponRow.reward_type === 'buffet_headcount') {
      return { ok: false, status: 422, error: 'coupon_buffet_not_allowed_takeaway' };
    }
    if (couponRow.status !== 'issued') {
      return { ok: false, status: 409, error: 'coupon_unavailable' };
    }
    const foodLines: CouponBillLine[] = snapshots.map((line, index) => ({
      lineKey: `${line.menuItemId}:${index}`,
      menuItemId: line.menuItemId,
      units: line.qty,
      unitCents: eurosToCents(line.unitPriceEur),
      cents: eurosToCents(line.lineTotalEur),
    }));
    const reward: CouponReward = {
      reward_type: couponRow.reward_type as CouponReward['reward_type'],
      amount: couponRow.amount as number | null,
      reward_payload: couponRow.reward_payload as CouponReward['reward_payload'],
    } as CouponReward;
    const { couponCents } = resolveCouponDiscounts(foodLines, [reward]);
    const discountCents = couponCents[0] ?? 0;
    if (discountCents <= 0) {
      return { ok: false, status: 422, error: 'coupon_not_applicable' };
    }
    const couponAmountEur = centsToEuros(discountCents);
    const totalEur = Number((subtotalEur + packagingFeeEur - couponAmountEur).toFixed(2));

    const { data: rpcData, error: rpcError } = await admin.rpc(
      'create_online_takeaway_order_with_coupon',
      {
        p_restaurant_id: restaurantId,
        p_customer_id: input.authenticatedCustomerId,
        p_coupon_id: couponId,
        p_coupon_amount: couponAmountEur,
        p_order: {
          order_code: orderCode,
          fulfillment_type: 'pickup',
          pickup_time_mode: input.pickupTimeMode,
          pickup_slot_time: input.pickupTimeMode === 'scheduled' ? input.pickupSlotTime : null,
          guest_name: input.guestName.trim(),
          guest_phone: input.guestPhone.trim(),
          guest_email: input.guestEmail?.trim() || null,
          guest_nif: input.guestNif?.trim() || null,
          guest_locale: input.guestLocale,
          guest_note: input.guestNote?.trim().slice(0, 300) || null,
          subtotal_eur: subtotalEur,
          packaging_fee_eur: packagingFeeEur,
          total_eur: totalEur,
          items_snapshot: snapshots,
          source: input.source,
          client_request_id: input.clientRequestId,
        },
      },
    );
    if (rpcError) {
      return { ok: false, status: 500, error: 'order_create_failed' };
    }
    const rpcResult = (rpcData ?? {}) as {
      ok?: boolean;
      error?: string;
      id?: string;
      order_code?: string;
      tracking_token?: string;
      payment_status?: string;
    };
    if (!rpcResult.ok || !rpcResult.id || !rpcResult.order_code || !rpcResult.tracking_token) {
      const code = rpcResult.error ?? 'order_create_failed';
      const status =
        code === 'coupon_buffet_not_allowed_takeaway' || code === 'coupon_not_applicable'
          ? 422
          : code === 'customer_program_disabled' || code === 'member_not_active'
            ? 403
            : code === 'coupon_in_use' || code === 'coupon_expired' || code === 'coupon_unavailable'
              ? 409
              : 500;
      return { ok: false, status, error: code };
    }
    return {
      ok: true,
      orderId: rpcResult.id,
      orderCode: rpcResult.order_code,
      trackingToken: rpcResult.tracking_token,
      paymentStatus: rpcResult.payment_status ?? 'unpaid',
    };
  }

  const totalEur = Number((subtotalEur + packagingFeeEur).toFixed(2));

  const { data: inserted, error: insertError } = await admin
    .from('online_takeaway_orders')
    .insert({
      restaurant_id: restaurantId,
      customer_id: input.authenticatedCustomerId ?? null,
      order_code: orderCode,
      fulfillment_type: 'pickup',
      status: 'pending_payment',
      pickup_time_mode: input.pickupTimeMode,
      pickup_slot_time: input.pickupTimeMode === 'scheduled' ? input.pickupSlotTime : null,
      guest_name: input.guestName.trim(),
      guest_phone: input.guestPhone.trim(),
      guest_email: input.guestEmail?.trim() || null,
      guest_nif: input.guestNif?.trim() || null,
      guest_locale: input.guestLocale,
      guest_note: input.guestNote?.trim().slice(0, 300) || null,
      delivery_address: null,
      delivery_provider: 'none',
      delivery_quote_id: null,
      delivery_eta_minutes: null,
      payment_provider: 'mock',
      payment_method: 'mock',
      payment_status: 'unpaid',
      subtotal_eur: subtotalEur,
      packaging_fee_eur: packagingFeeEur,
      delivery_fee_eur: 0,
      total_eur: totalEur,
      items_snapshot: snapshots,
      source: input.source,
      client_request_id: input.clientRequestId,
    })
    .select('id, order_code, tracking_token')
    .single();

  if (insertError || !inserted) {
    return { ok: false, status: 500, error: 'order_create_failed' };
  }

  return {
    ok: true,
    orderId: inserted.id as string,
    orderCode: inserted.order_code as string,
    trackingToken: inserted.tracking_token as string,
    paymentStatus: 'unpaid',
  };
}

const GUEST_ORDER_TRACKING_SELECT =
  'id, order_code, fulfillment_type, status, pickup_time_mode, pickup_slot_time, guest_locale, guest_note, delivery_eta_minutes, delivery_tracking_url, subtotal_eur, packaging_fee_eur, delivery_fee_eur, coupon_amount, total_eur, payment_status, daily_seq, items_snapshot, created_at, updated_at, handled_at, accepted_at, ready_at, completed_at';

/** Opaque Broadcast topic derived from tracking_token so the raw token never leaves HTTPS query/body. */
export function deriveOnlineTakeawayTrackChannel(trackingToken: string): string {
  const digest = createHash('sha256').update(trackingToken).digest('hex').slice(0, 32);
  return `online-takeaway-track:${digest}`;
}

async function notifyOnlineTakeawayOrderChanged(
  admin: SupabaseClient,
  trackingToken: string | null | undefined,
): Promise<void> {
  if (!trackingToken) return;
  const channel = admin.channel(deriveOnlineTakeawayTrackChannel(trackingToken));
  try {
    await channel.httpSend('status_changed', { at: new Date().toISOString() });
  } catch {
    // Best-effort doorbell: foreground catch-up covers transient Realtime failures.
  } finally {
    void admin.removeChannel(channel).catch(() => {});
  }
}

export async function getGuestOnlineTakeawayOrderByToken(
  admin: SupabaseClient,
  restaurantId: string,
  orderId: string,
  token: string,
): Promise<GuestOnlineTakeawayOrderView | null> {
  const { data, error } = await admin
    .from('online_takeaway_orders')
    .select(GUEST_ORDER_TRACKING_SELECT)
    .eq('restaurant_id', restaurantId)
    .eq('id', orderId)
    .eq('tracking_token', token)
    .maybeSingle();
  if (error || !data) return null;

  const row = data as {
    id: string;
    order_code: string;
    fulfillment_type: FulfillmentType;
    status: OnlineTakeawayOrderRow['status'];
    pickup_time_mode: 'asap' | 'scheduled';
    pickup_slot_time: string | null;
    guest_locale: 'pt' | 'en' | 'zh';
    guest_note: string | null;
    delivery_eta_minutes: number | null;
    delivery_tracking_url: string | null;
    subtotal_eur: number;
    packaging_fee_eur: number;
    delivery_fee_eur: number;
    coupon_amount?: number;
    total_eur: number;
    payment_status: 'unpaid' | 'pending' | 'paid' | 'failed' | 'refunded';
    daily_seq: number | null;
    items_snapshot: OnlineTakeawayOrderItemSnapshot[];
    created_at: string;
    updated_at: string;
    handled_at: string | null;
    accepted_at: string | null;
    ready_at: string | null;
    completed_at: string | null;
  };

  if (isOnlineTakeawayTrackingExpired(row)) {
    return null;
  }

  return {
    id: row.id,
    order_code: row.order_code,
    fulfillment_type: row.fulfillment_type,
    status: row.status,
    pickup_time_mode: row.pickup_time_mode,
    pickup_slot_time: row.pickup_slot_time,
    guest_locale: row.guest_locale,
    guest_note: row.guest_note,
    delivery_eta_minutes: row.delivery_eta_minutes,
    delivery_tracking_url: row.delivery_tracking_url,
    subtotal_eur: row.subtotal_eur,
    packaging_fee_eur: row.packaging_fee_eur,
    delivery_fee_eur: row.delivery_fee_eur,
    coupon_amount: Number(row.coupon_amount ?? 0),
    total_eur: row.total_eur,
    payment_status: row.payment_status,
    daily_seq: row.daily_seq,
    items_snapshot: row.items_snapshot,
    created_at: row.created_at,
    accepted_at: row.accepted_at,
    ready_at: row.ready_at,
    completed_at: row.completed_at,
    realtimeChannel: deriveOnlineTakeawayTrackChannel(token),
  };
}

export async function listOnlineTakeawayOrders(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<OnlineTakeawayOrderListItem[]> {
  const { data, error } = await admin
    .from('online_takeaway_orders')
    .select(ONLINE_TAKEAWAY_STAFF_LIST_SELECT)
    .eq('restaurant_id', restaurantId)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) {
    throw new Error(`online takeaway orders read failed: ${error.message}`);
  }

  const rows = (data ?? []) as unknown as OnlineTakeawayOrderListItem[];
  const sessionIds = Array.from(
    new Set(rows.map((r) => r.table_session_id).filter((id): id is string => Boolean(id))),
  );
  const standalonePaidIds = rows
    .filter((r) => !r.table_session_id && r.payment_status === 'paid')
    .map((r) => r.id);

  const [sessionsRes, ticketRowsRes] = await Promise.all([
    sessionIds.length
      ? admin
          .from('table_sessions')
          .select('id, status, table_id')
          .eq('restaurant_id', restaurantId)
          .in('id', sessionIds)
      : Promise.resolve({ data: [] }),
    standalonePaidIds.length
      ? fetchInPostgrestChunks<{ id: string; online_takeaway_order_id: string | null }>(
          standalonePaidIds,
          (chunk) =>
            admin
              .from('checkout_invoice_tickets')
              .select('id, online_takeaway_order_id')
              .eq('restaurant_id', restaurantId)
              .in('online_takeaway_order_id', chunk),
        )
      : Promise.resolve({ data: [] }),
  ]);

  const sessionById = new Map(
    (sessionsRes.data ?? []).map((s) => [
      s.id as string,
      {
        status: s.status as 'open' | 'billing' | 'closed',
        tableId: s.table_id as string,
      },
    ]),
  );
  const ticketIdByOrderId = new Map<string, string>();
  for (const t of ticketRowsRes.data) {
    if (t.online_takeaway_order_id) ticketIdByOrderId.set(t.online_takeaway_order_id, t.id);
  }

  const tableIds = Array.from(new Set(Array.from(sessionById.values()).map((s) => s.tableId)));
  const { data: tables } = tableIds.length
    ? await admin
        .from('restaurant_tables')
        .select('id, display_name')
        .eq('restaurant_id', restaurantId)
        .in('id', tableIds)
    : { data: [] };
  const tableNameById = new Map(
    (tables ?? []).map((t) => [t.id as string, (t.display_name as string) || '—']),
  );

  return rows.map((row) => {
    const ticketId = ticketIdByOrderId.get(row.id) ?? null;
    if (!row.table_session_id) {
      return ticketId ? { ...row, invoice_ticket_id: ticketId } : row;
    }
    const session = sessionById.get(row.table_session_id);
    if (!session) return row;
    return {
      ...row,
      table_session_status: session.status,
      table_display_name: tableNameById.get(session.tableId) ?? null,
    };
  });
}

export async function countPendingOnlineTakeawayOrders(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<number> {
  const { count, error } = await admin
    .from('online_takeaway_orders')
    .select('id', { count: 'exact', head: true })
    .eq('restaurant_id', restaurantId)
    .in('status', [...ONLINE_TAKEAWAY_PENDING_STATUSES]);
  if (error || count == null) return 0;
  return count;
}

export type StaffOnlineTakeawayAction =
  | 'accept'
  | 'decline'
  | 'cancel'
  | 'mark_ready'
  | 'complete'
  | 'collect_payment'
  | 'reprint_ticket'
  | 'start_checkout';

export type StaffOnlineTakeawayUpdateResult =
  | {
      ok: true;
      order: OnlineTakeawayOrderRow;
      checkout?: { tableId: string; billSplitId: string };
      invoiceTicketId?: string;
      ticketPrintError?: string;
    }
  | { ok: false; status: number; error: string };

async function printOnlineTakeawayStationTickets(
  admin: SupabaseClient,
  restaurantId: string,
  order: OnlineTakeawayOrderRow,
  batchId: string,
): Promise<{ ok: true; inserted: number } | { ok: false; error: string }> {
  const { data: restaurant } = await admin
    .from('restaurants')
    .select('name, print_locale, print_agent_config, timezone')
    .eq('id', restaurantId)
    .maybeSingle();
  if (!restaurant) {
    return { ok: false, error: 'restaurant_not_found' };
  }

  const locale =
    restaurant.print_locale === 'en' || restaurant.print_locale === 'pt' || restaurant.print_locale === 'zh'
      ? restaurant.print_locale
      : 'zh';

  const itemIds = Array.from(
    new Set(order.items_snapshot.map((line) => line.menuItemId).filter(Boolean)),
  );
  const { data: menuRows } = itemIds.length
    ? await admin
        .from('menu_items')
        .select('id, emoji, item_code, station_print_pt, station_print_en, station_print_zh')
        .eq('restaurant_id', restaurantId)
        .in('id', itemIds)
    : { data: [] };

  const menuMetaById = new Map<
    string,
    {
      emoji?: string | null;
      item_code?: string | null;
      station_print_pt?: boolean | null;
      station_print_en?: boolean | null;
      station_print_zh?: boolean | null;
    }
  >((menuRows ?? []).map((row) => [row.id as string, row]));

  const slipPrefix = `#${order.order_code} ${
    order.guest_name ?? getCustomerMessages(locale).cleared
  }`;
  const orderItems: OrderItem[] = order.items_snapshot.map((line, index) => {
    const meta = menuMetaById.get(line.menuItemId);
    const noteParts: string[] = [];
    if (index === 0) noteParts.push(slipPrefix);
    if (line.note?.trim()) noteParts.push(line.note.trim());
    if (index === 0 && order.guest_note?.trim()) noteParts.push(order.guest_note.trim());

    return {
      id: line.menuItemId,
      name: line.namePt || line.name,
      name_pt: line.namePt || line.name,
      name_en: line.nameEn || undefined,
      name_zh: line.nameZh || undefined,
      qty: line.qty,
      price: Number(line.unitPriceEur),
      emoji: meta?.emoji || '🍽️',
      note: noteParts.length > 0 ? noteParts.join(' · ') : undefined,
      item_code: meta?.item_code ?? null,
      station_print_pt:
        typeof meta?.station_print_pt === 'boolean' ? meta.station_print_pt : undefined,
      station_print_en:
        typeof meta?.station_print_en === 'boolean' ? meta.station_print_en : undefined,
      station_print_zh:
        typeof meta?.station_print_zh === 'boolean' ? meta.station_print_zh : undefined,
      item_status: 'pending',
      batch_id: batchId,
      added_at: order.accepted_at ?? order.created_at,
    };
  });

  const displayName =
    order.daily_seq != null
      ? formatOnlineTakeawayDailyLabel(order.daily_seq, locale)
      : `#${order.order_code}`;

  const enqueueRes = await enqueueStationTicketsForOnlineTakeaway({
    admin,
    restaurant: {
      id: restaurantId,
      name: (restaurant.name as string | null) ?? null,
      print_locale: (restaurant.print_locale as string | null) ?? null,
      timezone: parseRestaurantTimeZone(restaurant.timezone),
      print_agent_config: restaurant.print_agent_config,
    },
    takeawayOrderId: order.id,
    batchId,
    displayName,
    orderTimeIso: order.accepted_at ?? order.created_at,
    items: orderItems,
  });

  if (!enqueueRes.ok) {
    return { ok: false, error: enqueueRes.code };
  }
  return { ok: true, inserted: enqueueRes.inserted };
}

/** Notify any open guest tracking pages linked to a table session (fire-and-forget Broadcast). */
export async function notifyOnlineTakeawayOrdersForSession(
  admin: SupabaseClient,
  restaurantId: string,
  sessionId: string,
): Promise<void> {
  const { data } = await admin
    .from('online_takeaway_orders')
    .select('tracking_token')
    .eq('restaurant_id', restaurantId)
    .eq('table_session_id', sessionId);
  if (!data || data.length === 0) return;
  await Promise.all(
    data
      .map((row) => row.tracking_token as string | null)
      .filter((token): token is string => Boolean(token))
      .map((token) => notifyOnlineTakeawayOrderChanged(admin, token)),
  );
}

export async function updateOnlineTakeawayOrderStatus(
  admin: SupabaseClient,
  params: {
    restaurantId: string;
    orderId: string;
    action: StaffOnlineTakeawayAction;
    merchantNote?: string | null;
    paymentMethod?: string | null;
    multibancoAmount?: number | null;
    actorUserId: string;
    actorName: string;
    canCheckout?: boolean;
  },
): Promise<StaffOnlineTakeawayUpdateResult> {
  const { data: current, error: fetchError } = await admin
    .from('online_takeaway_orders')
    .select('*')
    .eq('restaurant_id', params.restaurantId)
    .eq('id', params.orderId)
    .maybeSingle();

  if (fetchError || !current) {
    return { ok: false, status: 404, error: 'order_not_found' };
  }

  const order = current as OnlineTakeawayOrderRow;
  const nowIso = new Date().toISOString();
  const patch: Record<string, unknown> = {
    handled_by_user_id: params.actorUserId,
    handled_by_name: params.actorName,
    handled_at: nowIso,
    updated_at: nowIso,
  };
  if (params.merchantNote !== undefined) {
    patch.merchant_note = params.merchantNote?.trim().slice(0, 300) || null;
  }

  if (params.action === 'start_checkout') {
    if (!params.canCheckout) {
      return { ok: false, status: 403, error: 'forbidden' };
    }
    if (!isOnlineTakeawayOrderActive(order.status)) {
      return { ok: false, status: 409, error: 'invalid_state_transition' };
    }
    if (!order.table_session_id) {
      return { ok: false, status: 409, error: 'no_linked_table_session' };
    }
    const { data: session } = await admin
      .from('table_sessions')
      .select('id, table_id, status')
      .eq('restaurant_id', params.restaurantId)
      .eq('id', order.table_session_id)
      .maybeSingle();
    if (!session || session.status === 'closed') {
      return { ok: false, status: 409, error: 'session_already_closed' };
    }
    const entered = await ensureStaffCheckoutEntryForTable(
      admin,
      params.restaurantId,
      session.table_id as string,
      { skipAutomaticPreBill: true },
    );
    if (!entered.ok) {
      return { ok: false, status: entered.status, error: entered.error };
    }
    return {
      ok: true,
      order,
      checkout: {
        tableId: session.table_id as string,
        billSplitId: entered.bill_split_id,
      },
    };
  }

  if (params.action === 'accept') {
    if (!isOnlineTakeawayOrderPending(order.status) || order.table_session_id) {
      return { ok: false, status: 409, error: 'invalid_state_transition' };
    }

    const { data: acceptedRows, error: rpcError } = await admin.rpc(
      'accept_online_takeaway_order',
      {
        p_restaurant_id: params.restaurantId,
        p_order_id: params.orderId,
        p_actor_user_id: params.actorUserId,
        p_actor_name: params.actorName,
        p_merchant_note:
          params.merchantNote !== undefined ? params.merchantNote?.trim().slice(0, 300) ?? '' : null,
      },
    );
    const accepted = Array.isArray(acceptedRows)
      ? (acceptedRows[0] as OnlineTakeawayOrderRow | undefined)
      : undefined;
    if (rpcError || !accepted) {
      return { ok: false, status: 409, error: rpcError?.message ?? 'invalid_state_transition' };
    }

    const printRes = await printOnlineTakeawayStationTickets(
      admin,
      params.restaurantId,
      accepted,
      `online-takeaway:${accepted.id}`,
    );
    await notifyOnlineTakeawayOrderChanged(admin, accepted.tracking_token);
    return {
      ok: true,
      order: accepted,
      ...(printRes.ok ? {} : { ticketPrintError: printRes.error }),
    };
  }

  if (params.action === 'reprint_ticket') {
    if (order.table_session_id || isOnlineTakeawayOrderPending(order.status) || order.status === 'declined' || order.status === 'cancelled' || order.status === 'refunded') {
      return { ok: false, status: 409, error: 'invalid_state_transition' };
    }
    const printRes = await printOnlineTakeawayStationTickets(
      admin,
      params.restaurantId,
      order,
      `online-takeaway-reprint:${order.id}:${randomUUID()}`,
    );
    if (!printRes.ok) {
      return { ok: false, status: 500, error: printRes.error };
    }
    return { ok: true, order };
  }

  if (params.action === 'collect_payment') {
    if (!params.canCheckout) {
      return { ok: false, status: 403, error: 'forbidden' };
    }
    if (order.table_session_id) {
      return { ok: false, status: 409, error: 'use_table_checkout_to_complete' };
    }
    if (order.payment_status === 'paid') {
      return { ok: false, status: 409, error: 'already_paid' };
    }
    if (
      order.status === 'declined' ||
      order.status === 'cancelled' ||
      order.status === 'refunded'
    ) {
      return { ok: false, status: 409, error: 'invalid_state_transition' };
    }

    const uiMethod: BillSyncPaymentMethod | null = parseBillSyncPaymentMethod(params.paymentMethod);
    if (!uiMethod) {
      return { ok: false, status: 422, error: 'invalid_payment_method' };
    }
    const tender = resolveCollectPaymentTender({
      uiMethod,
      dueAmount: Number(order.total_eur),
      multibancoAmount: params.multibancoAmount ?? null,
    });
    if (!tender.ok) {
      return { ok: false, status: 422, error: tender.error };
    }

    let orderCoupon: CouponReward | null = null;
    const orderCouponAmount = Number(order.coupon_amount ?? 0);
    if (order.coupon_id && orderCouponAmount > 0) {
      const { data: couponRow } = await admin
        .from('coupons')
        .select('reward_type, amount, reward_payload')
        .eq('restaurant_id', params.restaurantId)
        .eq('id', order.coupon_id)
        .maybeSingle();
      if (!couponRow) {
        return { ok: false, status: 409, error: 'coupon_unavailable' };
      }
      orderCoupon = couponRow as unknown as CouponReward;
    }

    const builtTicket = await buildOnlineTakeawayCollectionTicket({
      admin,
      restaurantId: params.restaurantId,
      order: {
        id: order.id,
        items_snapshot: order.items_snapshot,
        packaging_fee_eur: Number(order.packaging_fee_eur),
        total_eur: Number(order.total_eur),
        created_at: order.created_at,
        coupon: orderCoupon,
        coupon_amount: orderCouponAmount,
      },
      paymentMethod: tender.paymentMethod,
      paymentLines: tender.payment_lines,
    });
    if (!builtTicket.ok) {
      return { ok: false, status: 409, error: builtTicket.error };
    }

    const { data: rpcData, error: rpcError } = await admin.rpc('collect_online_takeaway_payment', {
      p_restaurant_id: params.restaurantId,
      p_order_id: params.orderId,
      p_payment_method: tender.paymentMethod,
      p_payment_lines: tender.payment_lines,
      p_actor_user_id: params.actorUserId,
      p_actor_name: params.actorName,
      p_ticket: {
        lines: builtTicket.ticket.lines,
        gross_before_discount: builtTicket.ticket.gross_before_discount,
        discount_total: builtTicket.ticket.discount_total,
        gross_total: builtTicket.ticket.gross_total,
        payment_method: builtTicket.ticket.payment_method,
        payment_lines: builtTicket.ticket.payment_lines,
      },
    });
    if (rpcError) {
      return { ok: false, status: 500, error: 'collect_payment_failed' };
    }
    const rpcResult = (rpcData ?? {}) as {
      ok?: boolean;
      error?: string;
      order?: OnlineTakeawayOrderRow;
      ticket_id?: string;
    };
    if (!rpcResult.ok || !rpcResult.order || !rpcResult.ticket_id) {
      const code = rpcResult.error ?? 'already_paid';
      const status =
        code === 'order_not_found'
          ? 404
          : code === 'already_paid' ||
              code === 'invalid_state_transition' ||
              code === 'use_table_checkout_to_complete' ||
              code === 'ticket_total_mismatch' ||
              code === 'ticket_payment_mismatch' ||
              code === 'coupon_unavailable'
            ? 409
            : 500;
      return { ok: false, status, error: code };
    }

    if (tender.cashPortion > 0) {
      await enqueueCashDrawerOpen({
        admin,
        restaurantId: params.restaurantId,
        sessionId: null,
        collectedPaymentId: null,
      });
    }
    await notifyOnlineTakeawayOrderChanged(admin, order.tracking_token);
    return {
      ok: true,
      order: { ...rpcResult.order, invoice_ticket_id: rpcResult.ticket_id },
      invoiceTicketId: rpcResult.ticket_id,
    };
  }

  if (params.action === 'decline' || params.action === 'cancel') {
    const allowedStatus =
      params.action === 'cancel'
        ? isOnlineTakeawayOrderActive(order.status)
        : isOnlineTakeawayOrderPending(order.status) ||
          order.status === 'accepted' ||
          order.status === 'preparing';
    if (!allowedStatus) {
      return { ok: false, status: 409, error: 'invalid_state_transition' };
    }
    if (order.table_session_id) {
      const [{ data: session }, { count: paymentCount }] = await Promise.all([
        admin
          .from('table_sessions')
          .select('status')
          .eq('restaurant_id', params.restaurantId)
          .eq('id', order.table_session_id)
          .maybeSingle(),
        admin
          .from('session_collected_payments')
          .select('id', { count: 'exact', head: true })
          .eq('restaurant_id', params.restaurantId)
          .eq('session_id', order.table_session_id),
      ]);
      if (session?.status === 'closed' || (paymentCount ?? 0) > 0) {
        return { ok: false, status: 409, error: 'table_session_has_payment_or_closed' };
      }
      if (session && session.status !== 'closed') {
        return { ok: false, status: 409, error: 'close_linked_table_first' };
      }
    } else if (order.payment_status === 'paid') {
      return { ok: false, status: 409, error: 'cannot_decline_paid_order' };
    }
    patch.status = params.action === 'cancel' ? 'cancelled' : 'declined';
  } else if (params.action === 'mark_ready') {
    if (order.status !== 'preparing' && order.status !== 'accepted') {
      return { ok: false, status: 409, error: 'invalid_state_transition' };
    }
    patch.ready_at = nowIso;
    if (!order.table_session_id && order.payment_status === 'paid') {
      patch.status = 'completed';
      patch.completed_at = nowIso;
    } else {
      patch.status = order.fulfillment_type === 'delivery' ? 'out_for_delivery' : 'ready';
    }
  } else if (params.action === 'complete') {
    if (!isOnlineTakeawayReadyStatus(order.status)) {
      return { ok: false, status: 409, error: 'invalid_state_transition' };
    }
    if (order.table_session_id) {
      const { data: session } = await admin
        .from('table_sessions')
        .select('status')
        .eq('restaurant_id', params.restaurantId)
        .eq('id', order.table_session_id)
        .maybeSingle();
      if (session && session.status !== 'closed') {
        return { ok: false, status: 409, error: 'use_table_checkout_to_complete' };
      }
    } else if (order.payment_status !== 'paid') {
      return { ok: false, status: 409, error: 'payment_required_to_complete' };
    }
    patch.status = 'completed';
    patch.completed_at = nowIso;
  }

  if (isOnlineTakeawayOrderTerminal(order.status)) {
    return { ok: false, status: 409, error: 'invalid_state_transition' };
  }

  let update = admin
    .from('online_takeaway_orders')
    .update(patch)
    .eq('id', params.orderId)
    .eq('restaurant_id', params.restaurantId)
    // Advanced or cancelled by someone else since the read above: write nothing.
    .eq('status', order.status);
  if (params.action === 'cancel' || params.action === 'decline') {
    // Never cancel an order whose payment was collected in the meantime.
    update = update.eq('payment_status', order.payment_status);
  }
  const { data: updated, error: updateError } = await update.select('*').maybeSingle();

  if (updateError) {
    return { ok: false, status: 500, error: 'update_failed' };
  }
  if (!updated) {
    return { ok: false, status: 409, error: 'invalid_state_transition' };
  }
  await notifyOnlineTakeawayOrderChanged(admin, order.tracking_token);
  return { ok: true, order: updated as OnlineTakeawayOrderRow };
}

export async function updateOnlineTakeawayStoreSettings(
  admin: SupabaseClient,
  restaurantId: string,
  settings: OnlineTakeawaySettings,
): Promise<OnlineTakeawaySettings> {
  const dbJson = onlineTakeawaySettingsToDbJson(settings);
  const { error } = await admin
    .from('restaurants')
    .update({ online_takeaway_settings: dbJson })
    .eq('id', restaurantId);
  if (error) throw new Error(error.message);
  return settings;
}

export async function setOnlineTakeawayPaused(
  admin: SupabaseClient,
  restaurantId: string,
  paused: boolean,
): Promise<boolean> {
  const { error } = await admin
    .from('restaurants')
    .update({ online_takeaway_paused: paused })
    .eq('id', restaurantId);
  if (error) throw new Error(error.message);
  return paused;
}
