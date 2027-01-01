/**
 * Server reads and writes of the coupons on a table's bill. What a coupon takes off is never stored:
 * every read prices it against the bill as it stands ({@link priceBillCoupons}).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { checkoutFailure, type CheckoutErrorCode } from '@/lib/checkout-error-codes';
import { priceBillCoupons } from '@/lib/coupons/bill-coupon-choices';
import type { BillCoupon } from '@/lib/coupons/bill-coupons';
import type { CouponReward } from '@/lib/coupons/coupon-rules';
import { loadCustomerSessionOrders } from '@/lib/customer-session-context';
import type { StaffHandler } from '@/lib/store-staff-context';
import type { BillSplit, Order } from '@/types';

type SplitRef = Pick<BillSplit, 'id' | 'restaurant_id' | 'session_id'>;
type SelectionRow = {
  bill_split_id: string;
  coupon_id: string;
  customer_id: string;
  coupons: CouponReward;
  customers: { name: string | null };
};

/**
 * Sole hydrate of {@link BillSplit.coupons}. Plans without coupons come back unchanged and cost one
 * query; a failed read throws, because the amount to collect would be wrong without it.
 */
export async function attachBillCoupons<Split extends SplitRef>(
  admin: SupabaseClient,
  splits: Split[],
  /** `orders` of the one session, when the caller has them; names stay off guest phones. */
  options: { orders?: Order[]; forGuest?: boolean } = {},
): Promise<Array<Split & { coupons?: BillCoupon[] }>> {
  if (splits.length === 0) return splits;
  const { data, error } = await admin
    .from('checkout_coupon_selections')
    .select(
      'bill_split_id, coupon_id, customer_id, coupons(reward_type, amount, reward_payload), customers(name)',
    )
    .in('restaurant_id', Array.from(new Set(splits.map((split) => split.restaurant_id))))
    .in(
      'bill_split_id',
      splits.map((split) => split.id),
    )
    .order('selected_at')
    .order('coupon_id');
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as unknown as SelectionRow[];
  if (rows.length === 0) return splits;

  return Promise.all(
    splits.map(async (split) => {
      const own = rows.filter((row) => row.bill_split_id === split.id);
      if (own.length === 0) return split;
      const orders =
        options.orders ??
        (await loadCustomerSessionOrders({
          admin,
          restaurantId: split.restaurant_id,
          sessionId: split.session_id as string,
        }));
      const coupons = priceBillCoupons(
        orders,
        own.map((row) => ({
          ...row.coupons,
          coupon_id: row.coupon_id,
          customer_id: options.forGuest ? null : row.customer_id,
          customer_name: options.forGuest ? null : row.customers.name,
        })),
      );
      return { ...split, coupons };
    }),
  );
}

/** Coupons a paid table was settled with, at the amount they really took off. */
export async function loadRedeemedCoupons(
  admin: SupabaseClient,
  restaurantId: string,
  sessionId: string,
): Promise<BillCoupon[]> {
  const { data, error } = await admin
    .from('coupons')
    .select('coupon_id:id, customer_id, reward_type, amount, reward_payload, redeemed_amount_total')
    .eq('restaurant_id', restaurantId)
    .eq('redeemed_session_id', sessionId)
    .order('id');
  if (error) throw new Error(error.message);
  return (data as unknown as Array<BillCoupon & { redeemed_amount_total: number }>).map(
    ({ redeemed_amount_total, ...coupon }) => ({
      ...coupon,
      customer_name: null,
      discount_eur: Number(redeemed_amount_total),
    }),
  );
}

type Failure = { ok: false; error: CheckoutErrorCode; status: number; message?: string };

export async function billSplitHasCoupons(
  admin: SupabaseClient,
  billSplitId: string,
): Promise<boolean> {
  const { count, error } = await admin
    .from('checkout_coupon_selections')
    .select('coupon_id', { count: 'exact', head: true })
    .eq('bill_split_id', billSplitId);
  if (error) throw new Error(error.message);
  return (count ?? 0) > 0;
}

/**
 * Every coupon the bill would then carry must take something off it, together. Ownership, validity,
 * occupancy and limits are decided by SQL `change_checkout_coupons` under the table lock.
 */
export async function checkCouponsFitBill(
  admin: SupabaseClient,
  params: {
    restaurantId: string;
    orders: Order[];
    /** Already on the bill and staying, in the order selected. */
    kept: readonly BillCoupon[];
    addIds: readonly string[];
  },
): Promise<{ ok: true } | Failure> {
  const { data, error } = await admin
    .from('coupons')
    .select('coupon_id:id, reward_type, amount, reward_payload')
    .eq('restaurant_id', params.restaurantId)
    .in('id', [...params.addIds])
    .order('id');
  if (error) throw new Error(error.message);
  if (data.length !== params.addIds.length) return checkoutFailure('coupon_unavailable');
  const priced = priceBillCoupons(params.orders, [
    ...params.kept,
    ...(data as unknown as Array<CouponReward & { coupon_id: string }>).map((coupon) => ({
      ...coupon,
      customer_id: null,
      customer_name: null,
    })),
  ]);
  return priced.every((coupon) => coupon.discount_eur > 0)
    ? { ok: true }
    : checkoutFailure('coupon_not_applicable');
}

/** Sole write of the coupons on an existing bill. `handler: null` = released by the system. */
export async function changeBillCoupons(
  admin: SupabaseClient,
  params: {
    restaurantId: string;
    billSplitId: string;
    addIds: readonly string[];
    removeIds: readonly string[];
    /** Owner of `addIds`. */
    customerId: string | null;
    replaceDiscount: boolean;
    handler: StaffHandler | null;
  },
): Promise<{ ok: true } | Failure> {
  const { data, error } = await admin.rpc('change_checkout_coupons', {
    p_restaurant_id: params.restaurantId,
    p_bill_split_id: params.billSplitId,
    p_add: params.addIds,
    p_remove: params.removeIds,
    p_customer_id: params.customerId,
    p_selected_by: 'staff',
    p_clear_discount: params.replaceDiscount,
    p_operator_id: params.handler?.userId ?? null,
    p_operator_name: params.handler?.displayName ?? null,
    p_operator_role: params.handler?.role ?? null,
  });
  if (error) return checkoutFailure('bill_update_failed', { message: error.message });
  return data === 'done' ? { ok: true } : checkoutFailure(data as CheckoutErrorCode);
}
