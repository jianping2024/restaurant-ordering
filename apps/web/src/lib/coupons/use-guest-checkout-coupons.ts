'use client';

import { useMemo, useState } from 'react';
import { buildCouponBillLines } from '@/lib/checkout-invoice-ticket';
import { couponChoices } from '@/lib/coupons/bill-coupon-choices';
import { billCouponTotal } from '@/lib/coupons/bill-coupons';
import type { MemberCoupons } from '@/lib/coupons/coupon-rules';
import type { MemberState } from '@/lib/customers/member-rules';
import { useCustomerData } from '@/lib/customers/use-customer-data';
import type { Order } from '@/types';

/** The member on this phone and the coupons picked for the whole-table call. Nothing is saved before the call. */
export function useGuestCheckoutCoupons({
  memberUrl,
  orders,
  canChoose,
}: {
  /** Null while the store has no membership program. */
  memberUrl: string | null;
  orders: Order[];
  /** Whole table, not called yet. */
  canChoose: boolean;
}) {
  const member = useCustomerData<MemberState>(memberUrl);
  const isMember = member.data?.state === 'member';
  const { data: coupons, reload } = useCustomerData<MemberCoupons>(
    memberUrl && isMember && canChoose ? `${memberUrl}/coupons` : null,
  );
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const lines = useMemo(() => buildCouponBillLines(orders), [orders]);
  const choices = useMemo(
    () =>
      canChoose && coupons
        ? couponChoices({
            lines,
            limits: coupons.limits,
            kept: [],
            coupons: coupons.items.filter((coupon) => coupon.state === 'usable'),
            selectedIds,
            inUseIds: coupons.on_bill_ids,
          })
        : [],
    [canChoose, coupons, lines, selectedIds],
  );
  const applied = choices.filter((choice) => choice.state === 'selected');

  return {
    member,
    limits: coupons?.limits ?? null,
    choices,
    couponIds: applied.map((choice) => choice.coupon.id),
    savedEur: billCouponTotal(applied.map((choice) => ({ discount_eur: choice.discountEur }))),
    toggle: (couponId: string, selected: boolean) =>
      setSelectedIds((ids) => [...ids.filter((id) => id !== couponId), ...(selected ? [couponId] : [])]),
    /** The call was refused because of a coupon: read them again and start over. */
    reset: () => {
      setSelectedIds([]);
      void member.reload();
      void reload();
    },
  };
}
