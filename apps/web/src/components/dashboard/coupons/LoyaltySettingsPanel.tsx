'use client';

import { useState } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import {
  COUPON_FIELD_CLASS,
  CouponField,
} from '@/components/dashboard/coupons/CouponRewardFields';
import { LoyaltyTierEditorModal } from '@/components/dashboard/coupons/LoyaltyTierEditorModal';
import { LoadPlaceholder } from '@/components/dashboard/customers/LoadPlaceholder';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { DecimalInput } from '@/components/ui/DecimalInput';
import { IntegerInput } from '@/components/ui/IntegerInput';
import { NativeSelect } from '@/components/ui/NativeSelect';
import { showToast } from '@/components/ui/Toast';
import { customerApi } from '@/lib/customers/client-api';
import { useCustomerData } from '@/lib/customers/use-customer-data';
import { couponRewardLabel, couponText } from '@/lib/i18n/coupon-messages';
import { customerErrorText, getCustomerMessages } from '@/lib/i18n/customer-messages';
import { getLoyaltyMessages, loyaltyErrorText } from '@/lib/i18n/loyalty-messages';
import type {
  LoyaltyAdminConfig,
  LoyaltyEarnMode,
  LoyaltyRewardTier,
  LoyaltyRules,
} from '@/lib/loyalty/loyalty-rules';

/** Loyalty earn rules + customer self-redeem reward menu. */
export function LoyaltySettingsPanel() {
  const { api } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getLoyaltyMessages(lang);
  const customerT = getCustomerMessages(lang);
  const url = api('/loyalty');
  const { data, setData, failed, reload } = useCustomerData<LoyaltyAdminConfig>(url);
  const [savingRules, setSavingRules] = useState(false);
  const [editing, setEditing] = useState<LoyaltyRewardTier | 'new' | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  if (!data) return <LoadPlaceholder failed={failed} onRetry={reload} />;

  const patchRules = (change: Partial<LoyaltyRules>) =>
    setData({ ...data, rules: { ...data.rules, ...change } });

  const saveRules = async () => {
    setSavingRules(true);
    const result = await customerApi(url, { method: 'PATCH', body: data.rules });
    setSavingRules(false);
    if (result.ok) showToast(customerT.saved, 'success');
    else showToast(loyaltyErrorText(t, result.error) || customerErrorText(customerT, result.error), 'error');
  };

  const toggleTier = async (tier: LoyaltyRewardTier) => {
    setTogglingId(tier.id);
    const result = await customerApi(api(`/loyalty/tiers/${tier.id}`), {
      method: 'PATCH',
      body: { enabled: !tier.enabled },
    });
    setTogglingId(null);
    if (result.ok) {
      showToast(customerT.saved, 'success');
      void reload();
    } else {
      showToast(loyaltyErrorText(t, result.error), 'error');
    }
  };

  return (
    <div className="space-y-5" data-testid="loyalty-settings">
      <section className="max-w-xl space-y-4 rounded-xl border border-brand-border bg-brand-card p-4 text-sm">
        <div>
          <h2 className="text-base font-semibold text-brand-text">{t.rulesTitle}</h2>
          <p className="mt-1 text-brand-text-muted">{t.rulesHint}</p>
        </div>
        <label className="flex cursor-pointer items-center justify-between gap-3">
          <span className="font-medium text-brand-text">{t.enabled}</span>
          <input
            type="checkbox"
            className="h-4 w-4 accent-brand-gold"
            checked={data.rules.enabled}
            onChange={(event) => patchRules({ enabled: event.target.checked })}
          />
        </label>
        <CouponField label={t.earnMode}>
          <NativeSelect
            className={COUPON_FIELD_CLASS}
            value={data.rules.earn_mode}
            onChange={(event) => patchRules({ earn_mode: event.target.value as LoyaltyEarnMode })}
          >
            <option value="per_amount">{t.modePerAmount}</option>
            <option value="per_visit">{t.modePerVisit}</option>
          </NativeSelect>
        </CouponField>
        <CouponField label={t.pointsPerUnit}>
          <IntegerInput
            className={COUPON_FIELD_CLASS}
            min={1}
            value={data.rules.points_per_unit}
            onChange={(value) => patchRules({ points_per_unit: value })}
          />
        </CouponField>
        {data.rules.earn_mode === 'per_amount' ? (
          <CouponField label={t.amountUnitEur}>
            <DecimalInput
              className={COUPON_FIELD_CLASS}
              value={data.rules.amount_unit_eur}
              onChange={(value) => patchRules({ amount_unit_eur: value })}
            />
          </CouponField>
        ) : null}
        <CouponField label={t.minSpendEur}>
          <DecimalInput
            className={COUPON_FIELD_CLASS}
            value={data.rules.min_spend_eur}
            onChange={(value) => patchRules({ min_spend_eur: value })}
          />
        </CouponField>
        <Button type="button" loading={savingRules} onClick={() => void saveRules()}>
          {customerT.save}
        </Button>
      </section>

      <section className="space-y-3 rounded-xl border border-brand-border bg-brand-card p-4 text-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-brand-text">{t.tiersTitle}</h2>
            <p className="mt-1 text-brand-text-muted">{t.tiersHint}</p>
          </div>
          <Button type="button" size="sm" onClick={() => setEditing('new')}>
            {t.addTier}
          </Button>
        </div>
        {data.tiers.length === 0 ? (
          <p className="py-4 text-center text-brand-text-muted">{t.tierEmpty}</p>
        ) : (
          <ul className="divide-y divide-brand-border/60">
            {data.tiers.map((tier) => (
              <li
                key={tier.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3"
                data-testid="loyalty-tier-row"
              >
                <div>
                  <p className="font-semibold text-brand-text">
                    {couponText(lang, tier.name) || couponRewardLabel(lang, tier)}
                  </p>
                  <p className="mt-0.5 text-xs text-brand-text-muted">
                    {tier.threshold_points} {t.pointsUnit} · {couponRewardLabel(lang, tier)} ·{' '}
                    {tier.valid_days}d
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setEditing(tier)}
                  >
                    {customerT.save === '保存' ? '编辑' : 'Edit'}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    loading={togglingId === tier.id}
                    onClick={() => void toggleTier(tier)}
                  >
                    {tier.enabled ? t.disable : t.enable}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {editing ? (
        <LoyaltyTierEditorModal
          tier={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            void reload();
          }}
        />
      ) : null}
    </div>
  );
}
