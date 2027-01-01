import type { CouponReward } from '@/lib/coupons/coupon-rules';
import { allocateProportionalCents, centsToEuros, eurosToCents } from '@/lib/money-allocation';

/** One line of the bill as coupons see it; money before any discount. */
export type CouponBillLine = {
  lineKey: string;
  menuItemId: string;
  /** Buffet lines only. */
  guestType?: 'adult' | 'child';
  /** Whole portions / heads. */
  units: number;
  unitCents: number;
  cents: number;
};

export type CouponDiscounts = {
  /** Same order as the coupons; 0 = this bill does not satisfy that coupon. */
  couponCents: number[];
  /** Same order as the lines. */
  lineCents: number[];
};

/** A coupon on a table's bill, with what it takes off the bill as it stands now. */
export type BillCoupon = CouponReward & {
  coupon_id: string;
  /** Null on guest phones: coupons of other people at the table stay anonymous. */
  customer_id: string | null;
  customer_name: string | null;
  /** 0 = the bill no longer satisfies it; it is given back when collecting. */
  discount_eur: number;
};

/**
 * Sole "what do these coupons take off this bill". Dish and headcount coupons first, each in the
 * order selected, then cash coupons spread over what is left. A coupon counts in full or not at all,
 * and something always stays to be paid.
 */
export function resolveCouponDiscounts(
  lines: readonly CouponBillLine[],
  coupons: readonly CouponReward[],
): CouponDiscounts {
  const billCents = lines.reduce((sum, line) => sum + line.cents, 0);
  const unitsLeft = lines.map((line) => line.units);
  const centsLeft = lines.map((line) => line.cents);
  const couponCents = coupons.map(() => 0);
  const payable = () => centsLeft.reduce((sum, cents) => sum + cents, 0);

  const apply = (index: number, parts: readonly number[]) => {
    const total = parts.reduce((sum, cents) => sum + cents, 0);
    if (total <= 0 || total >= payable()) return false;
    parts.forEach((cents, line) => (centsLeft[line]! -= cents));
    couponCents[index] = total;
    return true;
  };

  coupons.forEach((coupon, index) => {
    if (coupon.reward_type === 'cash') return;
    let missing =
      coupon.reward_type === 'menu_item' ? coupon.reward_payload.qty : coupon.reward_payload.count;
    const taken = lines.map((line, i) => {
      const fits =
        coupon.reward_type === 'menu_item'
          ? !line.guestType && line.menuItemId === coupon.reward_payload.menu_item_id
          : line.guestType === coupon.reward_payload.side;
      if (!fits || line.unitCents <= 0) return 0;
      const units = Math.min(missing, unitsLeft[i]!);
      missing -= units;
      return units;
    });
    if (missing > 0) return;
    const parts = taken.map((units, i) => Math.min(units * lines[i]!.unitCents, centsLeft[i]!));
    if (apply(index, parts)) taken.forEach((units, i) => (unitsLeft[i]! -= units));
  });

  coupons.forEach((coupon, index) => {
    if (coupon.reward_type !== 'cash') return;
    if (billCents < eurosToCents(coupon.reward_payload.min_spend_eur ?? 0)) return;
    const cents = eurosToCents(coupon.amount);
    if (cents >= payable()) return;
    apply(index, allocateProportionalCents(cents, centsLeft, (line) => lines[line]!.lineKey));
  });

  return { couponCents, lineCents: lines.map((line, i) => line.cents - centsLeft[i]!) };
}

export function billCouponTotal(
  coupons: ReadonlyArray<Pick<BillCoupon, 'discount_eur'>> | null | undefined,
): number {
  return centsToEuros(
    (coupons ?? []).reduce((sum, coupon) => sum + eurosToCents(coupon.discount_eur), 0),
  );
}
