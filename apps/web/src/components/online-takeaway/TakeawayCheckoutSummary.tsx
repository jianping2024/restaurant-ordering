'use client';

import { CouponChoiceList } from '@/components/coupons/CouponChoiceList';
import type { CouponChoice } from '@/lib/coupons/bill-coupon-choices';
import type { CouponTableLimits } from '@/lib/coupons/coupon-rules';

type Labels = {
  couponDiscount: string;
  subtotal: string;
  packagingFee: string;
  total: string;
};

/** Coupon picker + subtotal/packaging/coupon/total summary in the takeaway checkout sheet. */
export function TakeawayCheckoutSummary({
  showCoupons,
  choices,
  limits,
  submitting,
  onToggleCoupon,
  subtotalEur,
  packagingFeeEur,
  couponDiscountEur,
  totalEur,
  labels,
}: {
  showCoupons: boolean;
  choices: CouponChoice[];
  limits: CouponTableLimits;
  submitting: boolean;
  onToggleCoupon: (couponId: string, selected: boolean) => void;
  subtotalEur: number;
  packagingFeeEur: number;
  couponDiscountEur: number;
  totalEur: number;
  labels: Labels;
}) {
  return (
    <>
      {showCoupons && choices.length > 0 ? (
        <div className="space-y-2 border-t border-brand-border pt-3">
          <p className="text-xs font-semibold text-brand-text-muted">{labels.couponDiscount}</p>
          <CouponChoiceList
            choices={choices}
            limits={limits}
            disabled={submitting}
            onToggle={onToggleCoupon}
          />
        </div>
      ) : null}

      <div className="space-y-1 border-t border-brand-border pt-3 text-sm">
        <div className="flex justify-between text-brand-text-muted">
          <span>{labels.subtotal}</span>
          <span className="tabular-nums">€{subtotalEur.toFixed(2)}</span>
        </div>
        {packagingFeeEur > 0 ? (
          <div className="flex justify-between text-brand-text-muted">
            <span>{labels.packagingFee}</span>
            <span className="tabular-nums">€{packagingFeeEur.toFixed(2)}</span>
          </div>
        ) : null}
        {couponDiscountEur > 0 ? (
          <div className="flex justify-between text-brand-gold">
            <span>{labels.couponDiscount}</span>
            <span className="tabular-nums">−€{couponDiscountEur.toFixed(2)}</span>
          </div>
        ) : null}
        <div className="flex justify-between pt-1 text-base font-bold text-brand-ink">
          <span>{labels.total}</span>
          <span className="tabular-nums">€{totalEur.toFixed(2)}</span>
        </div>
      </div>
    </>
  );
}
