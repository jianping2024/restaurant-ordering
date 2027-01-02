'use client';

import { useEffect, useMemo, useState } from 'react';
import { couponChoices, type CouponChoice } from '@/lib/coupons/bill-coupon-choices';
import type { CouponBillLine } from '@/lib/coupons/bill-coupons';
import type { CouponTableLimits, GuestCoupon, MemberCoupons } from '@/lib/coupons/coupon-rules';
import { eurosToCents } from '@/lib/money-allocation';

const TAKEAWAY_COUPON_LIMITS: CouponTableLimits = {
  max_cash_coupons_per_table: 1,
  max_menu_item_coupons_per_table: 1,
  max_buffet_headcount_coupons_per_table: 0,
};

type CartCouponItem = {
  item: { id: string; price: number };
  qty: number;
};

/**
 * Loads eligible takeaway coupons (excludes `buffet_headcount`) for a signed-in member
 * and prices them against food lines only via the sole `couponChoices` helper.
 */
export function useTakeawayCouponPicker(params: {
  slug: string;
  memberEntry: boolean;
  open: boolean;
  cartList: readonly CartCouponItem[];
}): {
  limits: CouponTableLimits;
  choices: CouponChoice[];
  activeCouponId: string | null;
  discountEur: number;
  setSelectedCouponId: (couponId: string | null) => void;
} {
  const { slug, memberEntry, open, cartList } = params;
  const [memberCoupons, setMemberCoupons] = useState<GuestCoupon[] | null>(null);
  const [couponInUseIds, setCouponInUseIds] = useState<string[]>([]);
  const [selectedCouponId, setSelectedCouponId] = useState<string | null>(null);

  useEffect(() => {
    if (!memberEntry || !open) return;
    let cancelled = false;
    fetch(`/api/restaurants/${encodeURIComponent(slug)}/customer/member/coupons`, {
      cache: 'no-store',
    })
      .then((res) => (res.ok ? (res.json() as Promise<MemberCoupons>) : null))
      .then((data) => {
        if (cancelled || !data) return;
        setMemberCoupons(
          data.items.filter(
            (coupon) => coupon.reward_type !== 'buffet_headcount' && coupon.state === 'usable',
          ),
        );
        setCouponInUseIds(data.on_bill_ids ?? []);
      })
      .catch(() => {
        if (!cancelled) setMemberCoupons(null);
      });
    return () => {
      cancelled = true;
    };
  }, [memberEntry, open, slug]);

  const foodLines = useMemo<CouponBillLine[]>(
    () =>
      cartList.map((entry, index) => ({
        lineKey: `${entry.item.id}:${index}`,
        menuItemId: entry.item.id,
        units: entry.qty,
        unitCents: eurosToCents(entry.item.price),
        cents: eurosToCents(entry.item.price * entry.qty),
      })),
    [cartList],
  );

  const choices = useMemo(() => {
    if (!memberCoupons || memberCoupons.length === 0) return [];
    return couponChoices({
      lines: foodLines,
      limits: TAKEAWAY_COUPON_LIMITS,
      kept: [],
      coupons: memberCoupons,
      selectedIds: selectedCouponId ? [selectedCouponId] : [],
      inUseIds: couponInUseIds,
    });
  }, [memberCoupons, foodLines, selectedCouponId, couponInUseIds]);

  const active = useMemo(
    () => choices.find((choice) => choice.state === 'selected') ?? null,
    [choices],
  );

  return {
    limits: TAKEAWAY_COUPON_LIMITS,
    choices,
    activeCouponId: active?.coupon.id ?? null,
    discountEur: active?.discountEur ?? 0,
    setSelectedCouponId,
  };
}
