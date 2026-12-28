'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { OnlineTakeawayLinkCard } from '@/components/dashboard/online-takeaway/OnlineTakeawayLinkCard';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { Button } from '@/components/ui/Button';
import { DecimalInput } from '@/components/ui/DecimalInput';
import { IntegerInput } from '@/components/ui/IntegerInput';
import { PhoneInput } from '@/components/ui/PhoneInput';
import { composeE164Phone, splitE164Phone } from '@/lib/phone-input';
import { dashboardStoreHref, restaurantApiPath } from '@/lib/dashboard-store-routes';
import { fillTemplate } from '@/lib/i18n/fill-template';
import { getOnlineTakeawayMessages } from '@/lib/i18n/online-takeaway-messages';
import {
  DEFAULT_ONLINE_TAKEAWAY_SETTINGS,
  ONLINE_TAKEAWAY_CUTOFF_PRESETS,
  ONLINE_TAKEAWAY_SETTINGS_BOUNDS,
  onlineTakeawayWindowCutoffTime,
  resolveOnlineTakeawayWindowState,
  type OnlineTakeawaySettings,
  type OnlineTakeawaySettingsField,
} from '@/lib/online-takeaway/online-takeaway-rules';
import {
  RESTAURANT_WEEKDAY_KEYS,
  restaurantDayWindows,
  type RestaurantBusinessHours,
} from '@/lib/restaurant-business-hours';
import { zonedWeekdayMinutes, type RestaurantTimeZone } from '@/lib/zoned-time';

type Props = {
  slug: string;
  publicLink: string;
  initialSettings: OnlineTakeawaySettings | null;
  hours: RestaurantBusinessHours;
  timeZone: RestaurantTimeZone;
  initialNowIso: string;
};

type SaveState =
  | { kind: 'idle' }
  | { kind: 'saved' }
  | { kind: 'error'; message: string };

const FORM_INPUT_SURFACE_CLASS =
  'w-full rounded-xl border border-brand-border bg-brand-card px-3.5 py-2.5 text-brand-text tabular-nums focus:outline-none focus:ring-2 focus:ring-brand-gold/50';

function settingsEqual(a: OnlineTakeawaySettings, b: OnlineTakeawaySettings): boolean {
  return (
    a.pickupEnabled === b.pickupEnabled &&
    a.deliveryEnabled === b.deliveryEnabled &&
    a.prepMinutes === b.prepMinutes &&
    a.cutoffBeforeCloseMinutes === b.cutoffBeforeCloseMinutes &&
    a.packagingFeeEur === b.packagingFeeEur &&
    (a.whatsappPhone ?? null) === (b.whatsappPhone ?? null)
  );
}

export function OnlineTakeawaySettingsClient({
  slug,
  publicLink,
  initialSettings,
  hours,
  timeZone,
  initialNowIso,
}: Props) {
  const { lang } = useLanguage();
  const t = getOnlineTakeawayMessages(lang).staff;
  const bounds = ONLINE_TAKEAWAY_SETTINGS_BOUNDS;

  const [baseline, setBaseline] = useState<OnlineTakeawaySettings>(
    initialSettings ?? DEFAULT_ONLINE_TAKEAWAY_SETTINGS,
  );
  const [form, setForm] = useState<OnlineTakeawaySettings>(
    initialSettings ?? DEFAULT_ONLINE_TAKEAWAY_SETTINGS,
  );
  const [whatsappDraft, setWhatsappDraft] = useState(() =>
    splitE164Phone(initialSettings?.whatsappPhone ?? null),
  );
  const [saving, setSaving] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>({ kind: 'idle' });
  const [weekExpanded, setWeekExpanded] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  const now = useMemo(() => new Date(initialNowIso), [initialNowIso]);
  const { weekday: todayWeekday } = useMemo(() => zonedWeekdayMinutes(now, timeZone), [now, timeZone]);
  const todayKey = String(todayWeekday) as (typeof RESTAURANT_WEEKDAY_KEYS)[number];
  const todayWindows = restaurantDayWindows(hours, todayKey);
  const hasAnyHours = RESTAURANT_WEEKDAY_KEYS.some((d) => restaurantDayWindows(hours, d).length > 0);
  const isDirty = !settingsEqual(form, baseline);

  const previewState = useMemo(
    () => resolveOnlineTakeawayWindowState(hours, timeZone, form, now),
    [hours, timeZone, form, now],
  );

  const statusBadge = !hasAnyHours
    ? { label: t.cutoffPreviewStatusNoHours, className: 'border-brand-border text-brand-text-muted' }
    : !form.pickupEnabled && !form.deliveryEnabled
      ? { label: t.cutoffPreviewStatusDisabled, className: 'border-brand-border text-brand-text-muted' }
      : previewState.open
        ? {
            label: t.cutoffPreviewStatusOpen,
            className: 'border-emerald-600/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
          }
        : previewState.reason === 'cutoff'
          ? {
              label: t.cutoffPreviewStatusCutoff,
              className: 'border-amber-500/45 bg-amber-500/12 text-amber-800 dark:text-amber-300',
            }
          : { label: t.cutoffPreviewStatusClosed, className: 'border-brand-border text-brand-text-muted' };

  const todaySummary =
    todayWindows.length === 0
      ? fillTemplate(t.cutoffPreviewTodayClosed, { day: t.weekdays[todayWeekday] })
      : fillTemplate(t.cutoffPreviewToday, {
          day: t.weekdays[todayWeekday],
          hours: todayWindows.map((w) => `${w.open}–${w.close}`).join(' · '),
          cutoff: todayWindows
            .map((w) => onlineTakeawayWindowCutoffTime(w, form.cutoffBeforeCloseMinutes))
            .join(' · '),
        });

  function fieldLabelForError(field?: OnlineTakeawaySettingsField): string {
    switch (field) {
      case 'cutoffBeforeCloseMinutes':
        return t.cutoffMinutes;
      case 'prepMinutes':
        return t.prepMinutes;
      case 'packagingFeeEur':
        return t.packagingFee;
      case 'whatsappPhone':
        return t.whatsappPhoneLabel;
      default:
        return t.settingsTitle;
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSaveState({ kind: 'idle' });
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);

    try {
      const res = await fetch(restaurantApiPath(slug, '/online-takeaway/settings'), {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const data = (await res.json().catch(() => ({}))) as {
        settings?: OnlineTakeawaySettings;
        error?: string;
        field?: OnlineTakeawaySettingsField;
      };
      if (!res.ok || !data.settings) {
        setSaveState({
          kind: 'error',
          message:
            data.error === 'invalid_setting' && data.field
              ? fillTemplate(t.invalidField, { field: fieldLabelForError(data.field) })
              : t.saveFailed,
        });
        return;
      }
      setBaseline(data.settings);
      setForm(data.settings);
      setWhatsappDraft(splitE164Phone(data.settings.whatsappPhone));
      setSaveState({ kind: 'saved' });
      timerRef.current = window.setTimeout(() => setSaveState({ kind: 'idle' }), 2500);
    } catch {
      setSaveState({ kind: 'error', message: t.saveFailed });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="w-full space-y-6">
      <h1 className="font-heading text-3xl text-brand-text">{t.settingsTitle}</h1>

      <OnlineTakeawayLinkCard link={publicLink} />

      <form
        onSubmit={handleSave}
        className="divide-y divide-brand-border rounded-2xl border border-brand-border bg-brand-card shadow-sm"
      >
        {/* 1. Channels */}
        <section className="p-5 sm:p-6">
          <h2 className="text-sm font-semibold text-brand-ink">{t.sectionChannelsTitle}</h2>
          <div className="mt-4 flex items-center justify-between gap-4 rounded-xl border border-brand-border/80 bg-brand-bg/50 px-4 py-3.5">
            <div className="min-w-0">
              <div className="text-sm font-medium text-brand-text">{t.pickupEnabled}</div>
              <p className="mt-0.5 text-xs text-brand-text-muted">{t.pickupEnabledHint}</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={form.pickupEnabled}
              aria-label={t.pickupEnabled}
              onClick={() => setForm((prev) => ({ ...prev, pickupEnabled: !prev.pickupEnabled }))}
              className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                form.pickupEnabled ? 'bg-brand-gold' : 'bg-brand-border'
              }`}
            >
              <span
                className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                  form.pickupEnabled ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </section>

        {/* 2. Timing & Cutoff */}
        <section className="space-y-5 p-5 sm:p-6">
          <h2 className="text-sm font-semibold text-brand-ink">{t.sectionTimingTitle}</h2>

          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="takeaway-cutoff-minutes"
                className="block text-sm font-medium text-brand-text"
              >
                {t.cutoffMinutes}
              </label>
              <IntegerInput
                id="takeaway-cutoff-minutes"
                className={`mt-1.5 ${FORM_INPUT_SURFACE_CLASS}`}
                value={form.cutoffBeforeCloseMinutes}
                min={bounds.cutoffBeforeCloseMinutes.min}
                max={bounds.cutoffBeforeCloseMinutes.max}
                onChange={(cutoffBeforeCloseMinutes) =>
                  setForm((prev) => ({ ...prev, cutoffBeforeCloseMinutes }))
                }
              />
              <div className="mt-2 flex flex-wrap items-center gap-1.5" role="group" aria-label={t.cutoffPresetLabel}>
                {ONLINE_TAKEAWAY_CUTOFF_PRESETS.map((minutes) => {
                  const active = form.cutoffBeforeCloseMinutes === minutes;
                  return (
                    <button
                      key={minutes}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setForm((prev) => ({ ...prev, cutoffBeforeCloseMinutes: minutes }))
                      }
                      className={`rounded-full border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors ${
                        active
                          ? 'border-brand-gold bg-brand-gold/15 text-brand-ink'
                          : 'border-brand-border bg-brand-bg text-brand-text-muted hover:text-brand-ink'
                      }`}
                    >
                      {fillTemplate(t.cutoffMinutesShort, { min: minutes })}
                    </button>
                  );
                })}
              </div>
              <p className="mt-2 text-xs leading-relaxed text-brand-text-muted">
                {fillTemplate(t.cutoffHint, {
                  min: bounds.cutoffBeforeCloseMinutes.min,
                  max: bounds.cutoffBeforeCloseMinutes.max,
                })}
              </p>
            </div>

            <div>
              <label
                htmlFor="takeaway-prep-minutes"
                className="block text-sm font-medium text-brand-text"
              >
                {t.prepMinutes}
              </label>
              <IntegerInput
                id="takeaway-prep-minutes"
                className={`mt-1.5 ${FORM_INPUT_SURFACE_CLASS}`}
                value={form.prepMinutes}
                min={bounds.prepMinutes.min}
                max={bounds.prepMinutes.max}
                onChange={(prepMinutes) => setForm((prev) => ({ ...prev, prepMinutes }))}
              />
              <p className="mt-2 text-xs leading-relaxed text-brand-text-muted">
                {fillTemplate(t.prepHint, {
                  min: bounds.prepMinutes.min,
                  max: bounds.prepMinutes.max,
                })}
              </p>
            </div>
          </div>

          {/* Live effective rule preview */}
          <div className="rounded-xl border border-brand-border/80 bg-brand-bg/60 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-brand-text-muted">
                {t.cutoffPreviewTitle}
              </span>
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${statusBadge.className}`}
              >
                {statusBadge.label}
              </span>
            </div>

            {hasAnyHours ? (
              <>
                <p className="mt-2 text-sm font-medium text-brand-ink tabular-nums">
                  {todaySummary}
                </p>
                <button
                  type="button"
                  aria-expanded={weekExpanded}
                  onClick={() => setWeekExpanded((v) => !v)}
                  className="mt-2 text-xs font-medium text-brand-gold hover:underline"
                >
                  {t.cutoffPreviewWeekToggle} {weekExpanded ? '▴' : '▾'}
                </button>
                {weekExpanded ? (
                  <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
                    {RESTAURANT_WEEKDAY_KEYS.map((day) => {
                      const dNum = Number(day) as 1 | 2 | 3 | 4 | 5 | 6 | 7;
                      const isToday = dNum === todayWeekday;
                      const windows = restaurantDayWindows(hours, day);
                      return (
                        <li
                          key={day}
                          className={`flex items-center justify-between gap-3 rounded-lg px-3 py-1.5 text-xs ${
                            isToday
                              ? 'bg-brand-gold/12 font-semibold text-brand-ink'
                              : 'bg-brand-card/70 text-brand-text'
                          }`}
                        >
                          <span className={isToday ? 'text-brand-ink' : 'text-brand-text-muted'}>
                            {t.weekdays[dNum]}
                          </span>
                          <span className="text-right tabular-nums">
                            {windows.length === 0
                              ? t.cutoffPreviewClosedDay
                              : windows
                                  .map(
                                    (w) =>
                                      `${w.open}–${w.close} · ${fillTemplate(t.cutoffPreviewLastOrder, {
                                        time: onlineTakeawayWindowCutoffTime(
                                          w,
                                          form.cutoffBeforeCloseMinutes,
                                        ),
                                      })}`,
                                  )
                                  .join(' / ')}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </>
            ) : (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-brand-text-muted">{t.cutoffPreviewNoHoursHint}</p>
                <Link
                  href={dashboardStoreHref(slug, '/settings')}
                  className="text-xs font-semibold text-brand-gold hover:underline"
                >
                  {t.cutoffPreviewGoSettings} →
                </Link>
              </div>
            )}
          </div>
        </section>

        {/* 3. Fee & contact */}
        <section className="space-y-4 p-5 sm:p-6">
          <h2 className="text-sm font-semibold text-brand-ink">{t.sectionFeesContactTitle}</h2>
          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <label
                htmlFor="takeaway-packaging-fee"
                className="block text-sm font-medium text-brand-text"
              >
                {t.packagingFee}
              </label>
              <DecimalInput
                id="takeaway-packaging-fee"
                className={`mt-1.5 ${FORM_INPUT_SURFACE_CLASS}`}
                value={form.packagingFeeEur}
                min={bounds.packagingFeeEur.min}
                max={bounds.packagingFeeEur.max}
                onChange={(packagingFeeEur) =>
                  setForm((prev) => ({ ...prev, packagingFeeEur }))
                }
              />
              <p className="mt-1.5 text-xs text-brand-text-muted">
                {fillTemplate(t.packagingFeeHint, {
                  min: bounds.packagingFeeEur.min,
                  max: bounds.packagingFeeEur.max,
                })}
              </p>
            </div>

            <div>
              <label
                htmlFor="takeaway-whatsapp-phone"
                className="block text-sm font-medium text-brand-text"
              >
                {t.whatsappPhoneLabel}
              </label>
              <PhoneInput
                id="takeaway-whatsapp-phone"
                className="mt-1.5"
                dial={whatsappDraft.dial}
                national={whatsappDraft.national}
                clearable
                clearLabel={t.whatsappClearLabel}
                placeholder="912 345 678"
                onChange={(next) => {
                  setWhatsappDraft(next);
                  const composed = composeE164Phone(next.dial, next.national);
                  setForm((prev) => ({
                    ...prev,
                    whatsappPhone: composed || null,
                  }));
                }}
              />
              <p className="mt-1.5 text-xs text-brand-text-muted">
                {t.whatsappPhonePlaceholder}
              </p>
            </div>
          </div>
        </section>

        {/* Footer actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-b-2xl bg-brand-bg/30 px-5 py-4 sm:px-6">
          <div className="min-h-5 text-xs">
            {saveState.kind === 'error' ? (
              <p role="alert" className="mesa-alert-danger px-3 py-1.5 text-xs">
                {saveState.message}
              </p>
            ) : saveState.kind === 'saved' ? (
              <p role="status" className="mesa-alert-success px-3 py-1.5 text-xs">
                {t.saved}
              </p>
            ) : isDirty ? (
              <span className="font-medium text-brand-gold">{t.unsavedChanges}</span>
            ) : null}
          </div>
          <Button type="submit" variant="gold" loading={saving}>
            {t.save}
          </Button>
        </div>
      </form>
    </div>
  );
}
