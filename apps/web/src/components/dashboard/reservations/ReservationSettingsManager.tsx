'use client';

import { useState } from 'react';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { ReservationClosedDatesField } from '@/components/dashboard/reservations/ReservationClosedDatesField';
import { ReservationLinkCard } from '@/components/dashboard/reservations/ReservationLinkCard';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { IntegerInput } from '@/components/ui/IntegerInput';
import { FORM_CONTROL_SURFACE_CLASS } from '@/lib/form-control-text';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getReservationMessages } from '@/lib/i18n/reservation-messages';
import type { RestaurantBusinessHours } from '@/lib/restaurant-business-hours';
import {
  RESERVATION_SETTINGS_BOUNDS,
  type ReservationNumberSettings,
  type ReservationSettings,
} from '@/lib/reservations/reservation-rules';

type Props = {
  /** `{origin}/{slug}/reserve` — origin = host this dashboard is open on. */
  link: string;
  /** Store-local calendar day. */
  today: string;
  hours: RestaurantBusinessHours;
  initialSettings: ReservationSettings;
  isBuffetStore: boolean;
};

const FIELDS: {
  key: keyof ReservationNumberSettings;
  label: 'slotInterval' | 'lastBeforeClose' | 'window' | 'minParty' | 'largeParty' | 'defaultDuration';
  hint?: 'minPartyHint' | 'largePartyHint' | 'defaultDurationHint';
  hideForBuffet?: boolean;
}[] = [
  { key: 'slotIntervalMinutes', label: 'slotInterval' },
  { key: 'lastSlotBeforeCloseMinutes', label: 'lastBeforeClose' },
  { key: 'bookingWindowDays', label: 'window' },
  { key: 'minPartySize', label: 'minParty', hint: 'minPartyHint' },
  { key: 'largePartyHintSize', label: 'largeParty', hint: 'largePartyHint' },
  {
    key: 'defaultDurationMinutes',
    label: 'defaultDuration',
    hint: 'defaultDurationHint',
    hideForBuffet: true,
  },
];

/** Settings «订座»: the guest link to hand to the store + the booking rules. */
export function ReservationSettingsManager({ link, today, hours, initialSettings, isBuffetStore }: Props) {
  const { api } = useDashboardStore();
  const { lang } = useLanguage();
  const t = getReservationMessages(lang).settings;
  const [settings, setSettings] = useState(initialSettings);
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<'saved' | 'failed' | null>(null);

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
    <div className="w-full space-y-6">
      <h1 className="font-heading text-3xl text-brand-text">{t.title}</h1>
      <ReservationLinkCard link={link} />

      <section className="rounded-xl border border-brand-border bg-brand-card p-4 sm:p-6">
        <h2 className="text-sm font-semibold text-brand-text">{t.rulesTitle}</h2>
        <p className="mt-1 text-[13px] text-brand-text-muted">{t.hoursNote}</p>

        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {FIELDS.filter((f) => !(isBuffetStore && f.hideForBuffet)).map(({ key, label, hint }) => {
            const bounds = RESERVATION_SETTINGS_BOUNDS[key];
            return (
              <label key={key} className="block">
                <span className="block text-sm font-medium text-brand-text">{t[label]}</span>
                <IntegerInput
                  className={`${FORM_CONTROL_SURFACE_CLASS} border-brand-border mt-1 tabular-nums`}
                  value={settings[key]}
                  min={bounds.min}
                  max={bounds.max}
                  onChange={(value) => setSettings((current) => ({ ...current, [key]: value }))}
                />
                <span className="mt-1 block text-xs text-brand-text-muted">
                  {fillTemplate(t.range, { min: bounds.min, max: bounds.max })}
                  {hint ? ` · ${t[hint]}` : ''}
                </span>
              </label>
            );
          })}
        </div>

        {isBuffetStore ? (
          <p className="mt-3 rounded-lg border border-brand-border/80 bg-brand-bg/50 px-3 py-2 text-xs text-brand-text-muted">
            {t.buffetDurationNote}
          </p>
        ) : null}

        <ReservationClosedDatesField
          today={today}
          hours={hours}
          value={settings.closedDates}
          onChange={(closedDates) => setSettings((current) => ({ ...current, closedDates }))}
        />

        <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
          {result === 'saved' ? (
            <p role="status" className="mesa-alert-success px-4 py-2 text-sm">
              {t.saved}
            </p>
          ) : null}
          {result === 'failed' ? (
            <p role="alert" className="mesa-alert-danger px-4 py-2 text-sm">
              {t.saveFailed}
            </p>
          ) : null}
          <Button type="button" variant="gold" loading={saving} onClick={() => void save()}>
            {t.save}
          </Button>
        </div>
      </section>
    </div>
  );
}
