'use client';

import { useEffect } from 'react';
import { GUEST_PAGE_SECTION_CLASS } from '@/components/customer/GuestStorePage';
import { MEMBER_COUPONS_REFRESH_EVENT } from '@/components/member/MemberLoyalty';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import type { GuestCoupon, MemberCoupons as MemberCouponsData } from '@/lib/coupons/coupon-rules';
import { useCustomerData } from '@/lib/customers/use-customer-data';
import { couponRewardLabel, couponText, getCouponMessages } from '@/lib/i18n/coupon-messages';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getMemberMessages } from '@/lib/i18n/member-messages';

/** 「我的优惠券」: usable ones first, the rest folded away. */
export function MemberCoupons({ url }: { url: string }) {
  const { lang } = useLanguage();
  const t = getCouponMessages(lang);
  const memberT = getMemberMessages(lang);
  const { data, failed, reload } = useCustomerData<MemberCouponsData>(`${url}/coupons`);
  useEffect(() => {
    const onRefresh = () => void reload();
    window.addEventListener(MEMBER_COUPONS_REFRESH_EVENT, onRefresh);
    return () => window.removeEventListener(MEMBER_COUPONS_REFRESH_EVENT, onRefresh);
  }, [reload]);
  const coupons = data?.items;

  const usable = coupons?.filter((coupon) => coupon.state === 'usable') ?? [];
  const inactive = coupons?.filter((coupon) => coupon.state !== 'usable') ?? [];

  return (
    <section className={`${GUEST_PAGE_SECTION_CLASS} space-y-3`} data-testid="member-coupons">
      <h2 className="text-base font-semibold text-brand-text">{t.guestTitle}</h2>
      {coupons ? null : failed ? (
        <div className="space-y-2 text-sm">
          <p className="mesa-text-danger">{memberT.loadFailed}</p>
          <Button type="button" variant="outline" onClick={() => void reload()}>
            {memberT.retry}
          </Button>
        </div>
      ) : (
        <div className="h-16 animate-pulse rounded-xl bg-brand-bg" />
      )}
      {coupons && usable.length === 0 ? (
        <p className="text-sm text-brand-text-muted">{t.guestEmpty}</p>
      ) : null}
      <CouponCards coupons={usable} />
      {inactive.length > 0 ? (
        <details>
          <summary className="cursor-pointer text-sm text-brand-text-muted">
            {fillTemplate(t.guestInactive, { count: inactive.length })}
          </summary>
          <div className="mt-3 opacity-60">
            <CouponCards coupons={inactive} />
          </div>
        </details>
      ) : null}
    </section>
  );
}

function CouponCards({ coupons }: { coupons: GuestCoupon[] }) {
  const { lang } = useLanguage();
  const t = getCouponMessages(lang);
  return (
    <ul className="space-y-2">
      {coupons.map((coupon) => (
        <li
          key={coupon.id}
          data-testid="member-coupon"
          className="rounded-xl border border-brand-border bg-brand-bg px-4 py-3"
        >
          <p className="font-semibold text-brand-text">{couponRewardLabel(lang, coupon)}</p>
          <p className="mt-1 text-xs text-brand-text-muted">
            {[
              coupon.campaign_name ? couponText(lang, coupon.campaign_name) : '',
              coupon.state === 'voided'
                ? t.stateVoided
                : coupon.state === 'redeemed'
                  ? t.stateRedeemed
                  : fillTemplate(t.validUntil, { date: coupon.valid_until }),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {coupon.dish_missing ? (
            <p className="mt-1 text-xs mesa-text-danger">{t.dishMissing}</p>
          ) : null}
        </li>
      ))}
    </ul>
  );
}
