'use client';

import { useState } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { IntegerInput } from '@/components/ui/IntegerInput';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getReservationMessages } from '@/lib/i18n/reservation-messages';
import {
  RESERVATION_SETTINGS_BOUNDS,
  type ReservationSettings,
} from '@/lib/reservations/reservation-rules';

type Props = {
  /** `{origin}/{slug}/reserve?src=google` — origin = host this dashboard is open on. */
  link: string;
  initialSettings: ReservationSettings;
};

const FIELDS: { key: keyof ReservationSettings; label: 'slotInterval' | 'lastBeforeClose' | 'window' | 'largeParty' }[] = [
  { key: 'slotIntervalMinutes', label: 'slotInterval' },
  { key: 'lastSlotBeforeCloseMinutes', label: 'lastBeforeClose' },
  { key: 'bookingWindowDays', label: 'window' },
  { key: 'largePartyHintSize', label: 'largeParty' },
];

/** Settings «订座»: the guest link to hand to the store + the four slot parameters. */
export function ReservationSettingsManager({ link, initialSettings }: Props) {
  const { api } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getReservationMessages(lang).settings;
  const [settings, setSettings] = useState(initialSettings);
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<'saved' | 'failed' | null>(null);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard denied — the link stays selectable */
    }
  };

  const save = async () => {
    setSaving(true);
    setResult(null);
    try {
      const res = await fetch(api('/reservations/settings'), {
        method: 'PUT',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      const json = (await res.json().catch(() => ({}))) as { settings?: ReservationSettings };
      if (!res.ok || !json.settings) {
        setResult('failed');
        return;
      }
      setSettings(json.settings);
      setResult('saved');
    } catch {
      setResult('failed');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="w-full max-w-2xl space-y-6">
      <h1 className="font-heading text-3xl text-brand-text">{t.title}</h1>
      <section className="rounded-xl border border-brand-border bg-brand-card p-4 sm:p-6">
        <h2 className="text-sm font-semibold text-brand-text">{t.link}</h2>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            readOnly
            value={link}
            onFocus={(event) => event.currentTarget.select()}
            aria-label={t.link}
            className="min-w-0 flex-1 rounded-lg border border-brand-border bg-brand-bg px-3 py-2 font-mono text-sm text-brand-text"
          />
          <Button type="button" variant="outline" onClick={() => void copyLink()}>
            {copied ? t.copied : t.copy}
          </Button>
        </div>
        <p className="mt-2 text-[13px] leading-relaxed text-brand-text-muted">{t.linkHint}</p>
      </section>

      <section className="rounded-xl border border-brand-border bg-brand-card p-4 sm:p-6">
        <h2 className="text-sm font-semibold text-brand-text">{t.rulesTitle}</h2>
        <p className="mt-1 text-[13px] text-brand-text-muted">{t.hoursNote}</p>

        {result === 'saved' ? <p className="mesa-alert-success mt-4 px-4 py-2 text-sm">{t.saved}</p> : null}
        {result === 'failed' ? <p className="mesa-alert-danger mt-4 px-4 py-2 text-sm">{t.saveFailed}</p> : null}

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {FIELDS.map(({ key, label }) => {
            const bounds = RESERVATION_SETTINGS_BOUNDS[key];
            return (
              <label key={key} className="block">
                <span className="block text-sm font-medium text-brand-text">{t[label]}</span>
                <IntegerInput
                  className="mt-1"
                  value={settings[key]}
                  min={bounds.min}
                  max={bounds.max}
                  onChange={(value) => setSettings((current) => ({ ...current, [key]: value }))}
                />
                <span className="mt-1 block text-xs text-brand-text-muted">
                  {fillTemplate(t.range, { min: bounds.min, max: bounds.max })}
                  {key === 'largePartyHintSize' ? ` · ${t.largePartyHint}` : ''}
                </span>
              </label>
            );
          })}
        </div>

        <div className="mt-5 flex justify-end">
          <Button type="button" variant="gold" loading={saving} onClick={() => void save()}>
            {t.save}
          </Button>
        </div>
      </section>
    </div>
  );
}
