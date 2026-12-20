'use client';

import { useState } from 'react';
import { OnlineTakeawayLinkCard } from '@/components/dashboard/online-takeaway/OnlineTakeawayLinkCard';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { getOnlineTakeawayMessages } from '@/lib/i18n/online-takeaway-messages';
import {
  DEFAULT_ONLINE_TAKEAWAY_SETTINGS,
  type DeliveryProviderPreference,
  type OnlineTakeawaySettings,
} from '@/lib/online-takeaway/online-takeaway-rules';

export function OnlineTakeawaySettingsClient({
  slug,
  publicLink,
  initialSettings,
}: {
  slug: string;
  publicLink: string;
  initialSettings: OnlineTakeawaySettings | null;
}) {
  const { lang } = useLanguage();
  const t = getOnlineTakeawayMessages(lang).staff;

  const [form, setForm] = useState<OnlineTakeawaySettings>(
    initialSettings ?? DEFAULT_ONLINE_TAKEAWAY_SETTINGS,
  );
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedToast(false);
    try {
      const res = await fetch(
        `/api/restaurants/${encodeURIComponent(slug)}/online-takeaway/settings`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(form),
        },
      );
      if (res.ok) {
        const data = (await res.json()) as { settings?: OnlineTakeawaySettings };
        if (data.settings) setForm(data.settings);
        setSavedToast(true);
        setTimeout(() => setSavedToast(false), 2500);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <OnlineTakeawayLinkCard link={publicLink} />

      <form
        onSubmit={handleSave}
        className="space-y-4 rounded-2xl border border-brand-border bg-brand-card p-6"
      >
        <h2 className="text-lg font-bold text-brand-ink">{t.settingsTitle}</h2>

        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2 text-sm text-brand-text">
            <input
              type="checkbox"
              checked={form.pickupEnabled}
              onChange={(e) => setForm({ ...form, pickupEnabled: e.target.checked })}
            />
            {t.pickupEnabled}
          </label>
          <label className="flex items-center gap-2 text-sm text-brand-text">
            <input
              type="checkbox"
              checked={form.deliveryEnabled}
              onChange={(e) => setForm({ ...form, deliveryEnabled: e.target.checked })}
            />
            {t.deliveryEnabled}
          </label>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="text-xs font-medium text-brand-text-muted">{t.prepMinutes}</label>
            <input
              type="number"
              min={5}
              max={120}
              value={form.prepMinutes}
              onChange={(e) => setForm({ ...form, prepMinutes: Number(e.target.value) })}
              className="mt-1 w-full rounded-xl border border-brand-border bg-brand-bg px-3 py-2 text-sm text-brand-text"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-brand-text-muted">{t.cutoffMinutes}</label>
            <input
              type="number"
              min={0}
              max={180}
              value={form.cutoffBeforeCloseMinutes}
              onChange={(e) =>
                setForm({ ...form, cutoffBeforeCloseMinutes: Number(e.target.value) })
              }
              className="mt-1 w-full rounded-xl border border-brand-border bg-brand-bg px-3 py-2 text-sm text-brand-text"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-brand-text-muted">
              {t.minDeliveryOrder}
            </label>
            <input
              type="number"
              min={0}
              step="0.5"
              value={form.minDeliveryOrderEur}
              onChange={(e) =>
                setForm({ ...form, minDeliveryOrderEur: Number(e.target.value) })
              }
              className="mt-1 w-full rounded-xl border border-brand-border bg-brand-bg px-3 py-2 text-sm text-brand-text"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-brand-text-muted">{t.maxDistanceKm}</label>
            <input
              type="number"
              min={1}
              max={50}
              step="0.5"
              value={form.maxDeliveryDistanceKm}
              onChange={(e) =>
                setForm({ ...form, maxDeliveryDistanceKm: Number(e.target.value) })
              }
              className="mt-1 w-full rounded-xl border border-brand-border bg-brand-bg px-3 py-2 text-sm text-brand-text"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-brand-text-muted">{t.packagingFee}</label>
            <input
              type="number"
              min={0}
              step="0.1"
              value={form.packagingFeeEur}
              onChange={(e) => setForm({ ...form, packagingFeeEur: Number(e.target.value) })}
              className="mt-1 w-full rounded-xl border border-brand-border bg-brand-bg px-3 py-2 text-sm text-brand-text"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-brand-text-muted">{t.providerPref}</label>
            <select
              value={form.deliveryProviderPreference}
              onChange={(e) =>
                setForm({
                  ...form,
                  deliveryProviderPreference: e.target.value as DeliveryProviderPreference,
                })
              }
              className="mt-1 w-full rounded-xl border border-brand-border bg-brand-bg px-3 py-2 text-sm text-brand-text"
            >
              <option value="cheapest">{t.prefCheapest}</option>
              <option value="uber_direct">{t.prefUber}</option>
              <option value="glovo">{t.prefGlovo}</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <Button type="submit" disabled={saving}>
            {t.save}
          </Button>
          {savedToast ? <span className="text-xs font-medium text-brand-gold">{t.saved}</span> : null}
        </div>
      </form>
    </div>
  );
}
