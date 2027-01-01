'use client';

import { useLanguage } from '@/components/providers/LanguageProvider';
import { COUPON_TABLE_LIMIT, type CouponChoice } from '@/lib/coupons/bill-coupon-choices';
import type { CouponTableLimits } from '@/lib/coupons/coupon-rules';
import { couponRewardLabel, getCouponMessages } from '@/lib/i18n/coupon-messages';
import { fillTemplate } from '@/lib/i18n/fill-template';

/** Pick coupons for a bill: guest phone and till show the same rows and the same reasons. */
export function CouponChoiceList({
  choices,
  limits,
  disabled = false,
  onToggle,
}: {
  choices: CouponChoice[];
  limits: CouponTableLimits;
  disabled?: boolean;
  onToggle: (couponId: string, selected: boolean) => void;
}) {
  const { lang } = useLanguage();
  const t = getCouponMessages(lang);
  return (
    <ul className="space-y-2">
      {choices.map(({ coupon, state, discountEur }) => {
        const usable = state === 'selected' || state === 'available';
        return (
          <li key={coupon.id}>
            <label
              className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${
                state === 'selected'
                  ? 'border-brand-gold bg-brand-gold/10'
                  : 'border-brand-border bg-brand-bg'
              } ${usable ? 'cursor-pointer' : 'opacity-60'}`}
            >
              <input
                type="checkbox"
                className="h-5 w-5 shrink-0 accent-brand-gold"
                checked={state === 'selected'}
                disabled={disabled || !usable}
                onChange={(event) => onToggle(coupon.id, event.target.checked)}
              />
              <span className="min-w-0 flex-1">
                <span className="block break-words text-sm font-semibold text-brand-text">
                  {couponRewardLabel(lang, coupon)}
                </span>
                <span className="block text-xs text-brand-text-muted">
                  {state === 'limit'
                    ? fillTemplate(t.choiceLimit, {
                        count: limits[COUPON_TABLE_LIMIT[coupon.reward_type]],
                      })
                    : state === 'not_applicable'
                      ? t.choiceNotApplicable
                      : state === 'in_use'
                        ? t.choiceInUse
                        : fillTemplate(t.validUntil, { date: coupon.valid_until })}
                </span>
              </span>
              {usable ? (
                <span className="shrink-0 text-sm font-semibold tabular-nums text-brand-text">
                  −€{discountEur.toFixed(2)}
                </span>
              ) : null}
            </label>
          </li>
        );
      })}
    </ul>
  );
}
