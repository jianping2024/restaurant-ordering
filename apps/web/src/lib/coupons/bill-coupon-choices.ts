import { buildCouponBillLines } from '@/lib/checkout-invoice-ticket';
import {
  resolveCouponDiscounts,
  type BillCoupon,
  type CouponBillLine,
} from '@/lib/coupons/bill-coupons';
import type {
  CouponReward,
  CouponRewardType,
  CouponTableLimits,
  GuestCoupon,
} from '@/lib/coupons/coupon-rules';
import { centsToEuros } from '@/lib/money-allocation';
import type { Order } from '@/types';

/** Price the coupons on a bill against that bill as it stands. */
export function priceBillCoupons(
  orders: Order[],
  coupons: ReadonlyArray<Omit<BillCoupon, 'discount_eur'>>,
): BillCoupon[] {
  const { couponCents } = resolveCouponDiscounts(
    buildCouponBillLines(orders),
    coupons as readonly CouponReward[],
  );
  return coupons.map(
    (coupon, index) =>
      ({ ...coupon, discount_eur: centsToEuros(couponCents[index]!) }) as BillCoupon,
  );
}

export type CouponChoice = {
  coupon: GuestCoupon;
  /** `available` can be added now; the last three cannot. */
  state: 'selected' | 'available' | 'in_use' | 'limit' | 'not_applicable';
  /** What it takes off together with the coupons already on the bill; 0 when it cannot be added. */
  discountEur: number;
};

export const COUPON_TABLE_LIMIT: Record<CouponRewardType, keyof CouponTableLimits> = {
  cash: 'max_cash_coupons_per_table',
  menu_item: 'max_menu_item_coupons_per_table',
  buffet_headcount: 'max_buffet_headcount_coupons_per_table',
};

/**
 * Which coupons of one member can go on this bill, for the guest phone and the till. The server
 * decides again when they are saved.
 */
export function couponChoices(params: {
  lines: readonly CouponBillLine[];
  limits: CouponTableLimits;
  /** On the bill already and staying: coupons of other members. */
  kept: readonly CouponReward[];
  coupons: readonly GuestCoupon[];
  selectedIds: readonly string[];
  /** Waiting for payment on another table. */
  inUseIds: readonly string[];
}): CouponChoice[] {
  const { lines, limits, kept, coupons, inUseIds } = params;
  // A coupon picked earlier that the bill no longer satisfies is simply not selected any more.
  const selected: GuestCoupon[] = [];
  const onBill = () => [...kept, ...selected];
  const discountWith = (coupon: CouponReward) => {
    const { couponCents } = resolveCouponDiscounts(lines, [...onBill(), coupon]);
    return couponCents.every((cents) => cents > 0) ? centsToEuros(couponCents.at(-1)!) : 0;
  };
  const withinLimit = ({ reward_type }: CouponReward) =>
    onBill().filter((other) => other.reward_type === reward_type).length <
    limits[COUPON_TABLE_LIMIT[reward_type]];

  for (const id of params.selectedIds) {
    const coupon = coupons.find((row) => row.id === id);
    if (coupon && !inUseIds.includes(id) && withinLimit(coupon) && discountWith(coupon) > 0) selected.push(coupon);
  }
  const { couponCents } = resolveCouponDiscounts(lines, onBill());
  return coupons.map((coupon): CouponChoice => {
    const index = selected.indexOf(coupon);
    if (index >= 0) {
      const discountEur = centsToEuros(couponCents[kept.length + index]!);
      return { coupon, state: 'selected', discountEur };
    }
    if (inUseIds.includes(coupon.id)) return { coupon, state: 'in_use', discountEur: 0 };
    if (!withinLimit(coupon)) return { coupon, state: 'limit', discountEur: 0 };
    const discountEur = discountWith(coupon);
    return { coupon, state: discountEur > 0 ? 'available' : 'not_applicable', discountEur };
  });
}
