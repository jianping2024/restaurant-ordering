import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import type { CouponReward, LocalizedText } from '@/lib/coupons/coupon-rules';
import { notifyCustomerApplePassesUpdated } from '@/lib/customers/apple-wallet-server';
import { operatorArgs } from '@/lib/customers/customers-server';
import {
  DEFAULT_LOYALTY_RULES,
  type CustomerLoyaltySummary,
  type LoyaltyAdminConfig,
  type LoyaltyLedgerEntry,
  type LoyaltyRewardTier,
  type LoyaltyRules,
  type MemberLoyaltyView,
} from '@/lib/loyalty/loyalty-rules';
import { can, type Capabilities } from '@/lib/permissions/can';
import type { StaffHandler } from '@/lib/store-staff-context';

type Failure = { ok: false; status: number; error: string; limit?: number; balance?: number };
type Result<T> = { ok: true; data: T } | Failure;
type Operator = { handler: StaffHandler; capabilities: Capabilities };

const LEDGER_LIMIT = 50;

const REFUSALS: Record<string, number> = {
  invalid_loyalty_rule: 400,
  invalid_tier: 400,
  invalid_tier_name: 400,
  invalid_adjust: 400,
  invalid_request: 400,
  note_required: 400,
  not_found: 404,
  tier_not_found: 404,
  payment_not_found: 404,
  dish_not_found: 409,
  customer_program_disabled: 409,
  member_not_active: 409,
  insufficient_points: 409,
  over_points_limit: 409,
  correction_expired: 409,
  payment_no_member: 409,
  coupon_payment_locked: 409,
  same_member: 409,
};

function mapTierRow(
  row: Record<string, unknown>,
  existingDishIds: Set<string>,
): LoyaltyRewardTier {
  const payload = (row.reward_payload ?? {}) as Record<string, unknown>;
  const rewardType = row.reward_type as CouponReward['reward_type'];
  const dishId =
    rewardType === 'menu_item' && typeof payload.menu_item_id === 'string'
      ? payload.menu_item_id
      : null;
  return {
    id: row.id as string,
    name: (row.name ?? {}) as LocalizedText,
    threshold_points: Number(row.threshold_points),
    valid_days: Number(row.valid_days),
    enabled: row.enabled === true,
    sort_order: Number(row.sort_order ?? 0),
    reward_type: rewardType,
    amount: rewardType === 'cash' ? Number(row.reward_amount) : null,
    reward_payload: payload,
    dish_missing: dishId ? !existingDishIds.has(dishId) : false,
  } as LoyaltyRewardTier;
}

export async function loadLoyaltyRules(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<LoyaltyRules | null> {
  const { data, error } = await admin
    .from('loyalty_rules')
    .select('enabled, earn_mode, points_per_unit, amount_unit_eur, min_spend_eur')
    .eq('restaurant_id', restaurantId)
    .maybeSingle();
  if (error) return null;
  if (!data) return DEFAULT_LOYALTY_RULES;
  return {
    enabled: data.enabled === true,
    earn_mode: data.earn_mode === 'per_visit' ? 'per_visit' : 'per_amount',
    points_per_unit: Number(data.points_per_unit),
    amount_unit_eur: Number(data.amount_unit_eur),
    min_spend_eur: Number(data.min_spend_eur),
  };
}

export async function loadLoyaltyTiers(
  admin: SupabaseClient,
  restaurantId: string,
  options?: { onlyEnabled?: boolean },
): Promise<LoyaltyRewardTier[] | null> {
  let query = admin
    .from('loyalty_reward_tiers')
    .select(
      'id, name, threshold_points, reward_type, reward_amount, reward_payload, valid_days, enabled, sort_order',
    )
    .eq('restaurant_id', restaurantId)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });
  if (options?.onlyEnabled) query = query.eq('enabled', true);
  const { data, error } = await query;
  if (error) return null;
  const rows = (data ?? []) as Record<string, unknown>[];
  const dishIds = Array.from(
    new Set(
      rows
        .filter((r) => r.reward_type === 'menu_item')
        .map((r) => (r.reward_payload as Record<string, unknown> | null)?.menu_item_id)
        .filter((id): id is string => typeof id === 'string' && id.length > 0),
    ),
  );
  let existingDishIds = new Set<string>();
  if (dishIds.length > 0) {
    const dishes = await admin
      .from('menu_items')
      .select('id')
      .eq('restaurant_id', restaurantId)
      .in('id', dishIds);
    if (dishes.error) return null;
    existingDishIds = new Set((dishes.data ?? []).map((d) => d.id as string));
  }
  return rows.map((row) => mapTierRow(row, existingDishIds));
}

export async function loadLoyaltyAdminConfig(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<LoyaltyAdminConfig | null> {
  const [rules, tiers] = await Promise.all([
    loadLoyaltyRules(admin, restaurantId),
    loadLoyaltyTiers(admin, restaurantId),
  ]);
  if (!rules || !tiers) return null;
  return { rules, tiers };
}

export async function saveLoyaltyRules(
  admin: SupabaseClient,
  restaurantId: string,
  rules: LoyaltyRules,
  handler: StaffHandler,
): Promise<Result<{ status: 'done' }>> {
  const { data, error } = await admin.rpc('save_loyalty_rules', {
    p_restaurant_id: restaurantId,
    p_enabled: rules.enabled,
    p_earn_mode: rules.earn_mode,
    p_points_per_unit: rules.points_per_unit,
    p_amount_unit_eur: rules.amount_unit_eur,
    p_min_spend_eur: rules.min_spend_eur,
    ...operatorArgs(handler),
  });
  if (error) return { ok: false, status: 500, error: 'loyalty_save_failed' };
  const status = String(data);
  if (status !== 'done') {
    return { ok: false, status: REFUSALS[status] ?? 400, error: status };
  }
  return { ok: true, data: { status: 'done' } };
}

export async function saveLoyaltyTier(
  admin: SupabaseClient,
  restaurantId: string,
  input: {
    id: string | null;
    name: LocalizedText;
    threshold_points: number;
    reward: CouponReward;
    valid_days: number;
    sort_order: number;
  },
  handler: StaffHandler,
): Promise<Result<{ status: 'done'; id: string }>> {
  const { data, error } = await admin.rpc('save_loyalty_reward_tier', {
    p_restaurant_id: restaurantId,
    p_tier_id: input.id,
    p_name: input.name,
    p_threshold_points: input.threshold_points,
    p_reward_type: input.reward.reward_type,
    p_amount: input.reward.amount,
    p_payload: input.reward.reward_payload,
    p_valid_days: input.valid_days,
    p_sort_order: input.sort_order,
    ...operatorArgs(handler),
  });
  if (error) return { ok: false, status: 500, error: 'loyalty_save_failed' };
  const res = data as { status: string; id?: string };
  if (res.status !== 'done' || !res.id) {
    return { ok: false, status: REFUSALS[res.status] ?? 400, error: res.status };
  }
  return { ok: true, data: { status: 'done', id: res.id } };
}

export async function setLoyaltyTierEnabled(
  admin: SupabaseClient,
  restaurantId: string,
  tierId: string,
  enabled: boolean,
  handler: StaffHandler,
): Promise<Result<{ status: 'done' }>> {
  const { data, error } = await admin.rpc('set_loyalty_reward_tier_enabled', {
    p_restaurant_id: restaurantId,
    p_tier_id: tierId,
    p_enabled: enabled,
    ...operatorArgs(handler),
  });
  if (error) return { ok: false, status: 500, error: 'loyalty_save_failed' };
  const status = String(data);
  if (status !== 'done') {
    return { ok: false, status: REFUSALS[status] ?? 400, error: status };
  }
  return { ok: true, data: { status: 'done' } };
}

export async function loadCustomerLoyaltySummary(
  admin: SupabaseClient,
  restaurantId: string,
  customerId: string,
): Promise<CustomerLoyaltySummary | null> {
  const since30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const [balanceRes, earn30dRes, ledgerRes] = await Promise.all([
    admin.rpc('customer_loyalty_balance', {
      p_restaurant_id: restaurantId,
      p_customer_id: customerId,
    }),
    admin
      .from('customer_loyalty_ledger')
      .select('id', { count: 'exact', head: true })
      .eq('restaurant_id', restaurantId)
      .eq('customer_id', customerId)
      .in('reason', ['earn_dine_in', 'earn_takeaway'])
      .gte('created_at', since30d),
    admin
      .from('customer_loyalty_ledger')
      .select('id, delta, reason, source_type, source_id, origin_id, note, created_at')
      .eq('restaurant_id', restaurantId)
      .eq('customer_id', customerId)
      .order('created_at', { ascending: false })
      .limit(LEDGER_LIMIT),
  ]);
  if (balanceRes.error || earn30dRes.error || ledgerRes.error) return null;
  return {
    balance: Number(balanceRes.data ?? 0),
    earn_count_30d: Number(earn30dRes.count ?? 0),
    ledger: (ledgerRes.data ?? []) as LoyaltyLedgerEntry[],
  };
}

export async function loadMemberLoyaltyView(
  admin: SupabaseClient,
  restaurantId: string,
  customerId: string,
): Promise<MemberLoyaltyView | null> {
  const [rules, tiers, summary] = await Promise.all([
    loadLoyaltyRules(admin, restaurantId),
    loadLoyaltyTiers(admin, restaurantId, { onlyEnabled: true }),
    loadCustomerLoyaltySummary(admin, restaurantId, customerId),
  ]);
  if (!rules || !tiers || !summary) return null;
  return {
    enabled: rules.enabled,
    balance: summary.balance,
    rules,
    tiers: tiers.filter((tier) => !tier.dish_missing),
    ledger: summary.ledger,
  };
}

export async function redeemLoyaltyTier(
  admin: SupabaseClient,
  restaurantId: string,
  customerId: string,
  tierId: string,
  requestId: string,
  handler?: StaffHandler,
): Promise<
  Result<{ status: 'done'; coupon_id: string; valid_until: string; balance: number; duplicate: boolean }>
> {
  const { data, error } = await admin.rpc('redeem_loyalty_tier', {
    p_restaurant_id: restaurantId,
    p_customer_id: customerId,
    p_tier_id: tierId,
    p_request_id: requestId,
    p_operator_id: handler?.userId ?? null,
    p_operator_name: handler?.displayName ?? null,
    p_operator_role: handler?.role ?? null,
  });
  if (error) return { ok: false, status: 500, error: 'loyalty_redeem_failed' };
  const res = data as {
    status: string;
    coupon_id?: string;
    valid_until?: string;
    balance?: number;
    duplicate?: boolean;
  };
  if (res.status !== 'done' || !res.coupon_id || !res.valid_until) {
    return {
      ok: false,
      status: REFUSALS[res.status] ?? 409,
      error: res.status,
      balance: res.balance,
    };
  }
  if (!res.duplicate) {
    void notifyCustomerApplePassesUpdated(admin, restaurantId, customerId);
  }
  return {
    ok: true,
    data: {
      status: 'done',
      coupon_id: res.coupon_id,
      valid_until: res.valid_until,
      balance: Number(res.balance ?? 0),
      duplicate: res.duplicate === true,
    },
  };
}

export async function adjustLoyaltyPoints(
  admin: SupabaseClient,
  restaurantId: string,
  customerId: string,
  input: { delta: number; note: string; requestId: string },
  operator: Operator,
): Promise<Result<{ status: 'done'; balance: number; duplicate: boolean }>> {
  const { data, error } = await admin.rpc('adjust_loyalty_points', {
    p_restaurant_id: restaurantId,
    p_customer_id: customerId,
    p_delta: input.delta,
    p_note: input.note,
    p_request_id: input.requestId,
    p_unlimited: can(operator.capabilities, 'coupons.settings'),
    ...operatorArgs(operator.handler),
  });
  if (error) return { ok: false, status: 500, error: 'loyalty_adjust_failed' };
  const res = data as { status: string; balance?: number; limit?: number; duplicate?: boolean };
  if (res.status !== 'done') {
    return {
      ok: false,
      status: REFUSALS[res.status] ?? 409,
      error: res.status,
      limit: res.limit,
      balance: res.balance,
    };
  }
  if (!res.duplicate) {
    void notifyCustomerApplePassesUpdated(admin, restaurantId, customerId);
  }
  return {
    ok: true,
    data: {
      status: 'done',
      balance: Number(res.balance ?? 0),
      duplicate: res.duplicate === true,
    },
  };
}

export async function correctPaymentMember(
  admin: SupabaseClient,
  restaurantId: string,
  paymentId: string,
  input: { newCustomerId: string; requestId: string },
  handler: StaffHandler,
): Promise<Result<{ status: 'done'; reversed: number; credited: number; duplicate: boolean }>> {
  const { data, error } = await admin.rpc('correct_payment_member', {
    p_restaurant_id: restaurantId,
    p_payment_id: paymentId,
    p_new_customer_id: input.newCustomerId,
    p_request_id: input.requestId,
    ...operatorArgs(handler),
  });
  if (error) return { ok: false, status: 500, error: 'loyalty_correct_failed' };
  const res = data as { status: string; reversed?: number; credited?: number; duplicate?: boolean };
  if (res.status !== 'done') {
    return { ok: false, status: REFUSALS[res.status] ?? 409, error: res.status };
  }
  if (!res.duplicate) {
    void notifyCustomerApplePassesUpdated(admin, restaurantId, input.newCustomerId);
  }
  return {
    ok: true,
    data: {
      status: 'done',
      reversed: Number(res.reversed ?? 0),
      credited: Number(res.credited ?? 0),
      duplicate: res.duplicate === true,
    },
  };
}
