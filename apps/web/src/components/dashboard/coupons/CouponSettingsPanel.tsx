'use client';

import { useState } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { COUPON_FIELD_CLASS, CouponField } from '@/components/dashboard/coupons/CouponRewardFields';
import { LoadPlaceholder } from '@/components/dashboard/customers/LoadPlaceholder';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { DecimalInput } from '@/components/ui/DecimalInput';
import { IntegerInput } from '@/components/ui/IntegerInput';
import { showToast } from '@/components/ui/Toast';
import { COUPONS_PER_TABLE_MAX, type CouponSettings } from '@/lib/coupons/coupon-rules';
import { customerApi } from '@/lib/customers/client-api';
import { useCustomerData } from '@/lib/customers/use-customer-data';
import { getCouponMessages } from '@/lib/i18n/coupon-messages';
import { customerErrorText, getCustomerMessages } from '@/lib/i18n/customer-messages';
import { getLoyaltyMessages } from '@/lib/i18n/loyalty-messages';

const TABLE_LIMITS = [
  ['max_cash_coupons_per_table', 'typeCash'],
  ['max_menu_item_coupons_per_table', 'typeDish'],
  ['max_buffet_headcount_coupons_per_table', 'typeHeadcount'],
] as const;

/** Per-coupon limits, per-table limits and the store's verification e-mail cap. */
export function CouponSettingsPanel() {
  const { api } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getCouponMessages(lang);
  const customerT = getCustomerMessages(lang);
  const url = api('/coupons/settings');
  const { data: settings, setData: setSettings, failed, reload } = useCustomerData<CouponSettings>(url);
  const [saving, setSaving] = useState(false);

  if (!settings) return <LoadPlaceholder failed={failed} onRetry={reload} />;

  const patch = (change: Partial<CouponSettings>) => setSettings({ ...settings, ...change });
  const save = async () => {
    setSaving(true);
    const result = await customerApi(url, { method: 'PATCH', body: settings });
    setSaving(false);
    if (result.ok) showToast(customerT.saved, 'success');
    else showToast(customerErrorText(customerT, result.error), 'error');
  };

  return (
    <section
      className="max-w-xl space-y-4 rounded-xl border border-brand-border bg-brand-card p-4 text-sm"
      data-testid="coupon-settings"
    >
      <div>
        <h2 className="text-base font-semibold text-brand-text">{t.settingsTitle}</h2>
        <p className="mt-1 text-brand-text-muted">{t.settingsHint}</p>
      </div>
      <CouponField label={t.maxAmount}>
        <DecimalInput
          className={COUPON_FIELD_CLASS}
          value={settings.manual_coupon_max_amount_eur}
          onChange={(value) => patch({ manual_coupon_max_amount_eur: value })}
        />
      </CouponField>
      <CouponField label={t.maxQty}>
        <IntegerInput
          className={COUPON_FIELD_CLASS}
          min={1}
          value={settings.manual_coupon_max_item_qty}
          onChange={(value) => patch({ manual_coupon_max_item_qty: value })}
        />
      </CouponField>
      <CouponField label={t.maxHeadcount}>
        <IntegerInput
          className={COUPON_FIELD_CLASS}
          min={1}
          value={settings.manual_coupon_max_headcount}
          onChange={(value) => patch({ manual_coupon_max_headcount: value })}
        />
      </CouponField>
      <div>
        <h2 className="text-base font-semibold text-brand-text">{t.tableLimitTitle}</h2>
        <p className="mt-1 text-brand-text-muted">{t.tableLimitHint}</p>
      </div>
      {TABLE_LIMITS.map(([key, label]) => (
        <CouponField key={key} label={t[label]}>
          <IntegerInput
            className={COUPON_FIELD_CLASS}
            min={0}
            max={COUPONS_PER_TABLE_MAX}
            value={settings[key]}
            onChange={(value) => patch({ [key]: value })}
          />
        </CouponField>
      ))}
      <h2 className="text-base font-semibold text-brand-text">{t.emailTitle}</h2>
      <CouponField label={t.emailLimit}>
        <IntegerInput
          className={COUPON_FIELD_CLASS}
          min={1}
          value={settings.auth_email_daily_limit}
          onChange={(value) => patch({ auth_email_daily_limit: value })}
        />
      </CouponField>
      <CouponField label={getLoyaltyMessages(lang).manualPointsMax}>
        <IntegerInput
          className={COUPON_FIELD_CLASS}
          min={1}
          value={settings.manual_points_max_delta}
          onChange={(value) => patch({ manual_points_max_delta: value })}
        />
      </CouponField>
      <Button type="button" loading={saving} onClick={() => void save()}>
        {customerT.save}
      </Button>
    </section>
  );
}
