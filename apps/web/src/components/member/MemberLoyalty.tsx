'use client';

import { useState } from 'react';
import { GUEST_PAGE_SECTION_CLASS } from '@/components/customer/GuestStorePage';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { showToast } from '@/components/ui/Toast';
import { customerApi } from '@/lib/customers/client-api';
import { useCustomerData } from '@/lib/customers/use-customer-data';
import { couponRewardLabel, couponText } from '@/lib/i18n/coupon-messages';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getLoyaltyMessages, loyaltyErrorText } from '@/lib/i18n/loyalty-messages';
import type { MemberLoyaltyView } from '@/lib/loyalty/loyalty-rules';

export const MEMBER_COUPONS_REFRESH_EVENT = 'mesa:member-coupons-refresh';

/** Guest member points balance + active self-redeem reward menu. */
export function MemberLoyalty({ url }: { url: string }) {
  const { lang } = useLanguage();
  const t = getLoyaltyMessages(lang);
  const { data, reload } = useCustomerData<MemberLoyaltyView>(`${url}/loyalty`);
  const [busyTierId, setBusyTierId] = useState<string | null>(null);

  if (!data || (!data.enabled && data.balance === 0 && data.ledger.length === 0)) {
    return null;
  }

  const redeem = async (tierId: string) => {
    setBusyTierId(tierId);
    const res = await customerApi(`${url}/loyalty/redeem`, {
      method: 'POST',
      body: { tier_id: tierId, request_id: crypto.randomUUID() },
    });
    setBusyTierId(null);
    if (res.ok) {
      showToast(t.redeemDone, 'success');
      await reload();
      window.dispatchEvent(new Event(MEMBER_COUPONS_REFRESH_EVENT));
    } else {
      showToast(loyaltyErrorText(t, res.error), 'error');
    }
  };

  return (
    <section className={`${GUEST_PAGE_SECTION_CLASS} space-y-3`} data-testid="member-loyalty">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-brand-text">{t.redeemTitle}</h2>
        <span className="text-lg font-bold tabular-nums text-brand-gold" data-testid="member-points">
          {data.balance} {t.pointsUnit}
        </span>
      </div>
      {data.tiers.length === 0 ? (
        <p className="text-sm text-brand-text-muted">{t.redeemEmpty}</p>
      ) : (
        <>
          <p className="text-xs text-brand-text-muted">{t.redeemHint}</p>
          <ul className="space-y-2">
            {data.tiers.map((tier) => {
              const enough = data.balance >= tier.threshold_points;
              return (
                <li
                  key={tier.id}
                  data-testid="member-loyalty-tier"
                  className="flex items-center justify-between gap-3 rounded-xl border border-brand-border bg-brand-bg px-4 py-3"
                >
                  <div>
                    <p className="font-semibold text-brand-text">
                      {couponText(lang, tier.name) || couponRewardLabel(lang, tier)}
                    </p>
                    <p className="mt-0.5 text-xs text-brand-text-muted">
                      {fillTemplate(t.redeemCost, { points: tier.threshold_points })} ·{' '}
                      {couponRewardLabel(lang, tier)}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!enough || (busyTierId !== null && busyTierId !== tier.id)}
                    loading={busyTierId === tier.id}
                    onClick={() => void redeem(tier.id)}
                  >
                    {enough ? t.redeemBtn : t.redeemInsufficient}
                  </Button>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {data.ledger.length > 0 ? (
        <details>
          <summary className="cursor-pointer text-sm text-brand-text-muted">{t.ledgerTitle}</summary>
          <ul className="mt-2 divide-y divide-brand-border/60 text-xs">
            {data.ledger.map((row) => (
              <li key={row.id} className="flex justify-between gap-2 py-1.5">
                <span>
                  <span
                    className={`mr-1.5 font-semibold tabular-nums ${
                      row.delta > 0 ? 'text-emerald-600' : 'mesa-text-danger'
                    }`}
                  >
                    {row.delta > 0 ? `+${row.delta}` : row.delta}
                  </span>
                  {t.reasons[row.reason] ?? row.reason}
                </span>
                <span className="text-brand-text-muted">{row.created_at.slice(0, 10)}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}
