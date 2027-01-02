import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  DEFAULT_COUPON_SETTINGS,
  type CouponCampaign,
  type CouponCampaignInput,
  type CouponDish,
  type CouponFilter,
  type CouponListItem,
  type CouponListResult,
  type CouponRecipient,
  type CouponSettings,
  type GuestCoupon,
  type IssueCouponsInput,
  type IssueCouponsResult,
  type MemberCoupons,
  type OverCouponLimit,
  type SaveCampaignResult,
} from '@/lib/coupons/coupon-rules';
import { operatorArgs } from '@/lib/customers/customers-server';
import { normalizeTakeawayRole } from '@/lib/instore-takeaway';
import { can, type Capabilities } from '@/lib/permissions/can';
import type { StaffHandler } from '@/lib/store-staff-context';

type Failure = { ok: false; status: number; error: string };
type Result<T> = { ok: true; data: T } | Failure;
/** Who changes coupons, and whether the per-coupon limits bind them. */
type Operator = { handler: StaffHandler; capabilities: Capabilities };

const RECIPIENT_SEARCH_LIMIT = 20;
const GUEST_COUPON_LIMIT = 200;

/** SQL statuses that are refusals. The others are an answer the page shows (counts, limits). */
const REFUSALS: Record<string, number> = {
  campaign_not_found: 404,
  invalid_reward: 400,
  dish_not_found: 409,
  campaign_inactive: 409,
  member_not_active: 409,
  request_conflict: 409,
};

function answer<T extends { status: string }>(data: unknown, error: unknown): Result<T> {
  if (error) return { ok: false, status: 500, error: 'coupon_action_failed' };
  const result = data as T;
  const status = REFUSALS[result.status];
  return status ? { ok: false, status, error: result.status } : { ok: true, data: result };
}

function unlimited(operator: Operator): boolean {
  return can(operator.capabilities, 'coupons.settings');
}

/** The fields a guest may see; the staff list adds to them. */
function guestCoupon(row: CouponListItem): GuestCoupon {
  return {
    id: row.id,
    campaign_name: row.campaign_name,
    reward_type: row.reward_type,
    amount: row.amount,
    reward_payload: row.reward_payload,
    dish_missing: row.dish_missing,
    valid_until: row.valid_until,
    state: row.state,
  } as GuestCoupon;
}

export async function searchCoupons(
  admin: SupabaseClient,
  restaurantId: string,
  params: {
    customerId: string | null;
    q: string;
    filter: CouponFilter | null;
    limit: number;
    offset: number;
  },
): Promise<CouponListResult | null> {
  const { data, error } = await admin.rpc('search_coupons', {
    p_restaurant_id: restaurantId,
    p_customer_id: params.customerId,
    p_q: params.q,
    p_states: params.filter ? [params.filter] : null,
    p_limit: params.limit,
    p_offset: params.offset,
  });
  if (error) return null;
  const rows = (data ?? []) as (CouponListItem & {
    total_count: number;
    redeemed_total: number;
  })[];
  return {
    total: Number(rows[0]?.total_count ?? 0),
    redeemed_total: Number(rows[0]?.redeemed_total ?? 0),
    items: rows.map((row) => ({
      ...guestCoupon(row),
      source: row.source,
      customer_id: row.customer_id,
      customer_name: row.customer_name,
      void_reason: row.void_reason,
      created_at: row.created_at,
      redeemed_at: row.redeemed_at,
      redeemed_amount_total: row.redeemed_amount_total,
    })),
  };
}

/** One member's coupons and the table limits, without staff-only fields. */
export async function loadMemberCoupons(
  admin: SupabaseClient,
  restaurantId: string,
  customerId: string,
  filter: CouponFilter | null,
): Promise<MemberCoupons | null> {
  const [list, settings, onBill, onTakeaway] = await Promise.all([
    searchCoupons(admin, restaurantId, {
      customerId,
      q: '',
      filter,
      limit: GUEST_COUPON_LIMIT,
      offset: 0,
    }),
    loadCouponSettings(admin, restaurantId),
    admin
      .from('checkout_coupon_selections')
      .select('coupon_id')
      .eq('restaurant_id', restaurantId)
      .eq('customer_id', customerId),
    admin
      .from('online_takeaway_orders')
      .select('coupon_id')
      .eq('restaurant_id', restaurantId)
      .eq('customer_id', customerId)
      .not('coupon_id', 'is', null)
      .not('status', 'in', '(declined,cancelled)'),
  ]);
  if (!list || !settings || onBill.error || onTakeaway.error) return null;
  const onBillIds = new Set<string>(onBill.data.map((row) => row.coupon_id as string));
  for (const row of onTakeaway.data) {
    if (row.coupon_id) onBillIds.add(row.coupon_id as string);
  }
  return {
    items: list.items.map(guestCoupon),
    on_bill_ids: Array.from(onBillIds),
    limits: {
      max_cash_coupons_per_table: settings.max_cash_coupons_per_table,
      max_menu_item_coupons_per_table: settings.max_menu_item_coupons_per_table,
      max_buffet_headcount_coupons_per_table: settings.max_buffet_headcount_coupons_per_table,
    },
  };
}

export async function searchCouponRecipients(
  admin: SupabaseClient,
  restaurantId: string,
  q: string,
): Promise<CouponRecipient[] | null> {
  const { data, error } = await admin.rpc('search_coupon_recipients', {
    p_restaurant_id: restaurantId,
    p_q: q,
    p_limit: RECIPIENT_SEARCH_LIMIT,
  });
  return error ? null : ((data ?? []) as CouponRecipient[]);
}

/** Dishes a coupon can be for: the whole menu except takeaway packaging. */
export async function loadCouponDishes(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<CouponDish[] | null> {
  const { data, error } = await admin
    .from('menu_items')
    .select('id, item_code, name_pt, name_en, name_zh, takeaway_role')
    .eq('restaurant_id', restaurantId)
    .order('item_code');
  if (error) return null;
  return data
    .filter((row) => normalizeTakeawayRole(row.takeaway_role) !== 'packaging')
    .map(({ id, item_code, name_pt, name_en, name_zh }) => ({
      id,
      item_code,
      name_pt,
      name_en,
      name_zh,
    }));
}

export async function issueCoupons(
  admin: SupabaseClient,
  restaurantId: string,
  input: IssueCouponsInput,
  operator: Operator,
): Promise<Result<IssueCouponsResult>> {
  const manual = input.campaignId === null ? input : null;
  const { data, error } = await admin.rpc('issue_coupons', {
    p_restaurant_id: restaurantId,
    p_customer_ids: input.customerIds,
    p_campaign_id: input.campaignId,
    p_reward_type: manual?.reward.reward_type ?? null,
    p_amount: manual?.reward.amount ?? null,
    p_reward_payload: manual?.reward.reward_payload ?? null,
    p_valid_days: manual?.validDays ?? null,
    p_total_limit: input.totalLimit,
    p_unlimited: unlimited(operator),
    p_client_request_id: input.requestId,
    p_execute: input.execute,
    ...operatorArgs(operator.handler),
  });
  return answer<IssueCouponsResult>(data, error);
}

export async function voidCoupon(
  admin: SupabaseClient,
  restaurantId: string,
  couponId: string,
  reason: string | null,
  handler: StaffHandler,
): Promise<{ ok: true } | Failure> {
  const { data, error } = await admin.rpc('void_coupon', {
    p_restaurant_id: restaurantId,
    p_coupon_id: couponId,
    p_reason: reason,
    ...operatorArgs(handler),
  });
  if (error) return { ok: false, status: 500, error: 'coupon_action_failed' };
  if (data === 'redeemed') return { ok: false, status: 409, error: 'coupon_redeemed' };
  if (data === 'coupon_in_use_by_takeaway') {
    return { ok: false, status: 409, error: 'coupon_in_use_by_takeaway' };
  }
  return data === 'done' ? { ok: true } : { ok: false, status: 404, error: 'coupon_not_found' };
}

export async function listCouponCampaigns(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<CouponCampaign[] | null> {
  const { data, error } = await admin
    .from('coupon_campaigns')
    .select('id, name, enabled, starts_on, ends_on, reward_type, amount, reward_payload, valid_days')
    .eq('restaurant_id', restaurantId)
    .order('created_at', { ascending: false });
  return error ? null : (data as CouponCampaign[]);
}

export async function saveCouponCampaign(
  admin: SupabaseClient,
  restaurantId: string,
  input: CouponCampaignInput,
  operator: Operator,
): Promise<Result<SaveCampaignResult>> {
  const { data, error } = await admin.rpc('save_coupon_campaign', {
    p_restaurant_id: restaurantId,
    p_campaign_id: input.id,
    p_name: input.name,
    p_starts_on: input.starts_on,
    p_ends_on: input.ends_on,
    p_reward_type: input.reward_type,
    p_amount: input.amount,
    p_reward_payload: input.reward_payload,
    p_valid_days: input.valid_days,
    p_unlimited: unlimited(operator),
    ...operatorArgs(operator.handler),
  });
  return answer<SaveCampaignResult>(data, error);
}

export async function setCouponCampaignEnabled(
  admin: SupabaseClient,
  restaurantId: string,
  campaignId: string,
  enabled: boolean,
  operator: Operator,
): Promise<Result<OverCouponLimit | { status: 'done' }>> {
  const { data, error } = await admin.rpc('set_coupon_campaign_enabled', {
    p_restaurant_id: restaurantId,
    p_campaign_id: campaignId,
    p_enabled: enabled,
    p_unlimited: unlimited(operator),
    ...operatorArgs(operator.handler),
  });
  return answer(data, error);
}

export async function loadCouponSettings(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<CouponSettings | null> {
  const { data, error } = await admin
    .from('customer_program_settings')
    .select(
      'auth_email_daily_limit, manual_coupon_max_amount_eur, manual_coupon_max_item_qty, manual_coupon_max_headcount, max_cash_coupons_per_table, max_menu_item_coupons_per_table, max_buffet_headcount_coupons_per_table, manual_points_max_delta',
    )
    .eq('restaurant_id', restaurantId)
    .maybeSingle();
  return error ? null : ((data as CouponSettings | null) ?? DEFAULT_COUPON_SETTINGS);
}

export async function saveCouponSettings(
  admin: SupabaseClient,
  restaurantId: string,
  settings: CouponSettings,
  handler: StaffHandler,
): Promise<boolean> {
  const { error } = await admin.rpc('save_coupon_settings', {
    p_restaurant_id: restaurantId,
    p_auth_email_daily_limit: settings.auth_email_daily_limit,
    p_max_amount_eur: settings.manual_coupon_max_amount_eur,
    p_max_item_qty: settings.manual_coupon_max_item_qty,
    p_max_headcount: settings.manual_coupon_max_headcount,
    p_max_cash_per_table: settings.max_cash_coupons_per_table,
    p_max_menu_item_per_table: settings.max_menu_item_coupons_per_table,
    p_max_buffet_headcount_per_table: settings.max_buffet_headcount_coupons_per_table,
    p_manual_points_max_delta: settings.manual_points_max_delta,
    ...operatorArgs(handler),
  });
  return !error;
}
