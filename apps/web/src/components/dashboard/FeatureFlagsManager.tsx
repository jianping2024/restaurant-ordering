'use client';

import { dashboardStoreHref, restaurantApiPath } from '@/lib/dashboard-store-routes';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import Link from 'next/link';
import { ProFeatureBadge } from '@/components/dashboard/ProFeatureBadge';
import { Fragment, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ConfirmModal } from '@/components/ui/ConfirmModal';
import { IntegerInput } from '@/components/ui/IntegerInput';
import { SettingsStickySaveBar } from '@/components/dashboard/settings/SettingsStickySaveBar';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { getMessages } from '@/lib/i18n/messages';
import {
  groupRestaurantFeaturesForFeatureSettings,
  pickRestaurantFeatureFlagsForModules,
  type RestaurantFeatureKey,
  type ResolvedRestaurantFeatureFlags,
} from '@/lib/restaurant-features';
import {
  KITCHEN_READY_AFTER_MINUTES_MAX,
  KITCHEN_READY_AFTER_MINUTES_MIN,
} from '@/lib/print-agent-config';
import {
  OPERATION_LOG_RETENTION_DAYS_MAX,
  OPERATION_LOG_RETENTION_DAYS_MIN,
} from '@/lib/operation-logs/retention-days';
import {
  SUSHI_PER_PERSON_PER_ROUND_CAP_MAX,
  SUSHI_PER_PERSON_PER_ROUND_CAP_MIN,
  SUSHI_ROUND_CONFIRM_TIMEOUT_SECONDS_MAX,
  SUSHI_ROUND_CONFIRM_TIMEOUT_SECONDS_MIN,
  SUSHI_ROUND_COOLDOWN_SECONDS_MAX,
  SUSHI_ROUND_COOLDOWN_SECONDS_MIN,
} from '@/lib/table-order-round/settings';
import {
  ORDER_COOLDOWN_SECONDS_MAX,
  ORDER_COOLDOWN_SECONDS_MIN,
} from '@/lib/order-submit-cooldown-client';
import type { RestaurantBusinessHours } from '@/lib/restaurant-business-hours';
import { FEATURES_INTEGER_INPUT } from '@/components/dashboard/feature-settings-control-chrome';
import { GuestOrderStopSettingsFields } from '@/components/dashboard/GuestOrderStopSettingsFields';
import {
  emptyGuestOrderStopConfig,
  findInvalidGuestOrderStopTimeIndex,
  normalizeGuestOrderStopConfig,
  type GuestOrderStopConfig,
} from '@/lib/guest-order-stop';
import { normalizeHmInput } from '@/lib/number-input';
import { isSushiBuffetMode, type BuffetServiceMode } from '@mesa/shared';

type Props = {
  embedded?: boolean;
  isSuspended?: boolean;
  initialFlags: ResolvedRestaurantFeatureFlags;
  /** Pro-gated toggles not effective for this restaurant: shown locked with an upgrade link. */
  proLockedFeatureKeys?: readonly RestaurantFeatureKey[];
  /** Ops-owned buffet mode; sushi round card only when sushi. */
  buffetServiceMode: BuffetServiceMode;
  initialOrderCooldownSeconds: number;
  initialOperationLogRetentionDays: number;
  initialKitchenReadyAfterMinutes: number;
  initialTakeawayVatRate: number;
  initialGuestOrderStop?: GuestOrderStopConfig;
  businessHours: RestaurantBusinessHours;
  initialSushiRoundOrderingEnabled: boolean;
  initialSushiPerPersonPerRoundCap: number;
  initialSushiRoundConfirmTimeoutSeconds: number;
  initialSushiRoundCooldownSeconds: number;
  initialSushiMenuVegetarianFilterEnabled: boolean;
  initialSushiMenuAllergenFilterEnabled: boolean;
};

type FeatureSettingsDraft = {
  flags: ResolvedRestaurantFeatureFlags;
  proLockedFeatureKeys: readonly RestaurantFeatureKey[];
  orderCooldownSeconds: number;
  operationLogRetentionDays: number;
  kitchenReadyAfterMinutes: number;
  takeawayVatRate: number;
  guestOrderStop: GuestOrderStopConfig;
  showSushiRoundSettings: boolean;
  sushiRoundOrderingEnabled: boolean;
  sushiPerPersonPerRoundCap: number;
  sushiRoundConfirmTimeoutSeconds: number;
  sushiRoundCooldownSeconds: number;
  sushiMenuVegetarianFilterEnabled: boolean;
  sushiMenuAllergenFilterEnabled: boolean;
};

function editableFeatureFlags(
  flags: ResolvedRestaurantFeatureFlags,
  proLockedFeatureKeys: readonly RestaurantFeatureKey[],
): Partial<Record<RestaurantFeatureKey, boolean>> {
  const modules = groupRestaurantFeaturesForFeatureSettings().map((g) => g.module.id);
  return Object.fromEntries(
    Object.entries(pickRestaurantFeatureFlagsForModules(flags, modules)).filter(
      ([key]) => !proLockedFeatureKeys.includes(key as RestaurantFeatureKey),
    ),
  ) as Partial<Record<RestaurantFeatureKey, boolean>>;
}

function serializeFeatureSettingsDraft(draft: FeatureSettingsDraft): string {
  const hasInvalidStopRow =
    draft.flags.guest_order_stop_enabled &&
    findInvalidGuestOrderStopTimeIndex(draft.guestOrderStop.times) !== null;
  const serializedStop = hasInvalidStopRow
    ? draft.guestOrderStop
    : normalizeGuestOrderStopConfig({
        times: draft.guestOrderStop.times.map((t) => normalizeHmInput(t) ?? ''),
        afterCloseMinutes: draft.guestOrderStop.afterCloseMinutes,
      });

  return JSON.stringify({
    flags: editableFeatureFlags(draft.flags, draft.proLockedFeatureKeys),
    orderCooldownSeconds: draft.orderCooldownSeconds,
    operationLogRetentionDays: draft.operationLogRetentionDays,
    kitchenReadyAfterMinutes: draft.kitchenReadyAfterMinutes,
    takeawayVatRate: draft.takeawayVatRate,
    guestOrderStop: serializedStop,
    ...(draft.showSushiRoundSettings
      ? {
          sushiRoundOrderingEnabled: draft.sushiRoundOrderingEnabled,
          sushiPerPersonPerRoundCap: draft.sushiPerPersonPerRoundCap,
          sushiRoundConfirmTimeoutSeconds: draft.sushiRoundConfirmTimeoutSeconds,
          sushiRoundCooldownSeconds: draft.sushiRoundCooldownSeconds,
          sushiMenuVegetarianFilterEnabled: draft.sushiMenuVegetarianFilterEnabled,
          sushiMenuAllergenFilterEnabled: draft.sushiMenuAllergenFilterEnabled,
        }
      : {}),
  });
}

export function FeatureFlagsManager({
  embedded,
  isSuspended = false,
  initialFlags,
  proLockedFeatureKeys = [],
  buffetServiceMode,
  initialOrderCooldownSeconds,
  initialOperationLogRetentionDays,
  initialKitchenReadyAfterMinutes,
  initialTakeawayVatRate,
  initialGuestOrderStop,
  businessHours,
  initialSushiRoundOrderingEnabled,
  initialSushiPerPersonPerRoundCap,
  initialSushiRoundConfirmTimeoutSeconds,
  initialSushiRoundCooldownSeconds,
  initialSushiMenuVegetarianFilterEnabled,
  initialSushiMenuAllergenFilterEnabled,
}: Props) {
  const { slug: storeSlug } = useDashboardStore();
  const router = useRouter();
  const { lang } = useLanguage();
  const messages = getMessages(lang);
  const t = messages.featureSettings;
  const settingsCopy = messages.settings;
  const proBadgeLabel = messages.premiumUpgrade.proBadge;
  const showSushiRoundSettings = isSushiBuffetMode(buffetServiceMode);
  const initialStopConfig = normalizeGuestOrderStopConfig(
    initialGuestOrderStop ?? emptyGuestOrderStopConfig(),
  );

  const [flags, setFlags] = useState(initialFlags);
  const [takeawayCloseConfirmOpen, setTakeawayCloseConfirmOpen] = useState(false);
  const [orderCooldownSeconds, setOrderCooldownSeconds] = useState(initialOrderCooldownSeconds);
  const [operationLogRetentionDays, setOperationLogRetentionDays] = useState(
    initialOperationLogRetentionDays,
  );
  const [kitchenReadyAfterMinutes, setKitchenReadyAfterMinutes] = useState(
    initialKitchenReadyAfterMinutes,
  );
  const [takeawayVatRate, setTakeawayVatRate] = useState(initialTakeawayVatRate);
  const [guestOrderStop, setGuestOrderStop] = useState<GuestOrderStopConfig>(initialStopConfig);
  const [invalidStopTimeIndex, setInvalidStopTimeIndex] = useState<number | null>(null);
  const [sushiRoundOrderingEnabled, setSushiRoundOrderingEnabled] = useState(
    initialSushiRoundOrderingEnabled,
  );
  const [sushiPerPersonPerRoundCap, setSushiPerPersonPerRoundCap] = useState(
    initialSushiPerPersonPerRoundCap,
  );
  const [sushiRoundConfirmTimeoutSeconds, setSushiRoundConfirmTimeoutSeconds] = useState(
    initialSushiRoundConfirmTimeoutSeconds,
  );
  const [sushiRoundCooldownSeconds, setSushiRoundCooldownSeconds] = useState(
    initialSushiRoundCooldownSeconds,
  );
  const [sushiMenuVegetarianFilterEnabled, setSushiMenuVegetarianFilterEnabled] = useState(
    initialSushiMenuVegetarianFilterEnabled,
  );
  const [sushiMenuAllergenFilterEnabled, setSushiMenuAllergenFilterEnabled] = useState(
    initialSushiMenuAllergenFilterEnabled,
  );
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    serializeFeatureSettingsDraft({
      flags: initialFlags,
      proLockedFeatureKeys,
      orderCooldownSeconds: initialOrderCooldownSeconds,
      operationLogRetentionDays: initialOperationLogRetentionDays,
      kitchenReadyAfterMinutes: initialKitchenReadyAfterMinutes,
      takeawayVatRate: initialTakeawayVatRate,
      guestOrderStop: initialStopConfig,
      showSushiRoundSettings,
      sushiRoundOrderingEnabled: initialSushiRoundOrderingEnabled,
      sushiPerPersonPerRoundCap: initialSushiPerPersonPerRoundCap,
      sushiRoundConfirmTimeoutSeconds: initialSushiRoundConfirmTimeoutSeconds,
      sushiRoundCooldownSeconds: initialSushiRoundCooldownSeconds,
      sushiMenuVegetarianFilterEnabled: initialSushiMenuVegetarianFilterEnabled,
      sushiMenuAllergenFilterEnabled: initialSushiMenuAllergenFilterEnabled,
    }),
  );
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');

  const currentSnapshot = useMemo(
    () =>
      serializeFeatureSettingsDraft({
        flags,
        proLockedFeatureKeys,
        orderCooldownSeconds,
        operationLogRetentionDays,
        kitchenReadyAfterMinutes,
        takeawayVatRate,
        guestOrderStop,
        showSushiRoundSettings,
        sushiRoundOrderingEnabled,
        sushiPerPersonPerRoundCap,
        sushiRoundConfirmTimeoutSeconds,
        sushiRoundCooldownSeconds,
        sushiMenuVegetarianFilterEnabled,
        sushiMenuAllergenFilterEnabled,
      }),
    [
      flags,
      proLockedFeatureKeys,
      orderCooldownSeconds,
      operationLogRetentionDays,
      kitchenReadyAfterMinutes,
      takeawayVatRate,
      guestOrderStop,
      showSushiRoundSettings,
      sushiRoundOrderingEnabled,
      sushiPerPersonPerRoundCap,
      sushiRoundConfirmTimeoutSeconds,
      sushiRoundCooldownSeconds,
      sushiMenuVegetarianFilterEnabled,
      sushiMenuAllergenFilterEnabled,
    ],
  );
  const isDirty = currentSnapshot !== savedSnapshot;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSuspended) {
      setError(settingsCopy.restaurantSuspended);
      return;
    }

    setError('');
    setSuccess(false);

    if (flags.guest_order_stop_enabled) {
      const badIndex = findInvalidGuestOrderStopTimeIndex(guestOrderStop.times);
      if (badIndex !== null) {
        setInvalidStopTimeIndex(badIndex);
        setError(t.guestOrderStopTimeInvalid);
        return;
      }
    }
    setInvalidStopTimeIndex(null);

    const normalizedStopToSend = normalizeGuestOrderStopConfig({
      times: guestOrderStop.times
        .map((time) => normalizeHmInput(time))
        .filter((time): time is string => Boolean(time)),
      afterCloseMinutes: guestOrderStop.afterCloseMinutes,
    });

    setSaving(true);
    try {
      const res = await fetch(restaurantApiPath(storeSlug, '/features'), {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          flags: editableFeatureFlags(flags, proLockedFeatureKeys),
          orderCooldownSeconds,
          operationLogRetentionDays,
          kitchenReadyAfterMinutes,
          takeawayVatRate,
          guestOrderStop: {
            times: normalizedStopToSend.times,
            afterCloseMinutes: normalizedStopToSend.afterCloseMinutes,
          },
          ...(showSushiRoundSettings
            ? {
                sushiRoundOrderingEnabled,
                sushiPerPersonPerRoundCap,
                sushiRoundConfirmTimeoutSeconds,
                sushiRoundCooldownSeconds,
                sushiMenuVegetarianFilterEnabled,
                sushiMenuAllergenFilterEnabled,
              }
            : {}),
        }),
      });

      const json = (await res.json().catch(() => ({}))) as {
        error?: string;
        flags?: ResolvedRestaurantFeatureFlags;
        orderCooldownSeconds?: number;
        operationLogRetentionDays?: number;
        kitchenReadyAfterMinutes?: number;
        takeawayVatRate?: number;
        guestOrderStop?: { times?: string[]; afterCloseMinutes?: number };
        sushiRoundOrderingEnabled?: boolean;
        sushiPerPersonPerRoundCap?: number;
        sushiRoundConfirmTimeoutSeconds?: number;
        sushiRoundCooldownSeconds?: number;
        sushiMenuVegetarianFilterEnabled?: boolean;
        sushiMenuAllergenFilterEnabled?: boolean;
      };

      if (!res.ok) {
        if (json.error === 'migration_required') setError(t.migrationRequired);
        else if (json.error === 'restaurant_suspended') setError(settingsCopy.restaurantSuspended);
        else if (json.error === 'takeaway_group_has_open_sessions') {
          setFlags((prev) => ({ ...prev, takeaway_ordering: true }));
          setError(t.takeawayCloseBlockedOpenSessions);
        } else if (json.error === 'invalid_order_cooldown_seconds') {
          setError(t.orderCooldownSecondsInvalid);
        } else if (json.error === 'invalid_kitchen_ready_after_minutes') {
          setError(t.kitchenReadyAfterMinutesInvalid);
        } else if (json.error === 'invalid_operation_log_retention_days') {
          setError(t.operationLogRetentionDaysInvalid);
        } else if (json.error === 'invalid_takeaway_vat_rate') {
          setError(t.takeawayVatRateInvalid);
        } else if (json.error === 'invalid_guest_order_stop') {
          setError(t.guestOrderStopInvalid);
        } else if (json.error?.startsWith('invalid_sushi_')) setError(t.sushiRoundInvalid);
        else setError(t.saveFail);
        return;
      }

      const nextFlags = json.flags ?? flags;
      const nextOrderCooldownSeconds = json.orderCooldownSeconds ?? orderCooldownSeconds;
      const nextOperationLogRetentionDays =
        json.operationLogRetentionDays ?? operationLogRetentionDays;
      const nextKitchenReadyAfterMinutes =
        json.kitchenReadyAfterMinutes ?? kitchenReadyAfterMinutes;
      const nextTakeawayVatRate = json.takeawayVatRate ?? takeawayVatRate;
      const nextGuestOrderStop = json.guestOrderStop
        ? normalizeGuestOrderStopConfig(json.guestOrderStop)
        : normalizedStopToSend;
      const nextSushiRoundOrderingEnabled =
        json.sushiRoundOrderingEnabled ?? sushiRoundOrderingEnabled;
      const nextSushiPerPersonPerRoundCap =
        json.sushiPerPersonPerRoundCap ?? sushiPerPersonPerRoundCap;
      const nextSushiRoundConfirmTimeoutSeconds =
        json.sushiRoundConfirmTimeoutSeconds ?? sushiRoundConfirmTimeoutSeconds;
      const nextSushiRoundCooldownSeconds =
        json.sushiRoundCooldownSeconds ?? sushiRoundCooldownSeconds;
      const nextSushiMenuVegetarianFilterEnabled =
        json.sushiMenuVegetarianFilterEnabled ?? sushiMenuVegetarianFilterEnabled;
      const nextSushiMenuAllergenFilterEnabled =
        json.sushiMenuAllergenFilterEnabled ?? sushiMenuAllergenFilterEnabled;

      setFlags(nextFlags);
      setOrderCooldownSeconds(nextOrderCooldownSeconds);
      setOperationLogRetentionDays(nextOperationLogRetentionDays);
      setKitchenReadyAfterMinutes(nextKitchenReadyAfterMinutes);
      setTakeawayVatRate(nextTakeawayVatRate);
      setGuestOrderStop(nextGuestOrderStop);
      setSushiRoundOrderingEnabled(nextSushiRoundOrderingEnabled);
      setSushiPerPersonPerRoundCap(nextSushiPerPersonPerRoundCap);
      setSushiRoundConfirmTimeoutSeconds(nextSushiRoundConfirmTimeoutSeconds);
      setSushiRoundCooldownSeconds(nextSushiRoundCooldownSeconds);
      setSushiMenuVegetarianFilterEnabled(nextSushiMenuVegetarianFilterEnabled);
      setSushiMenuAllergenFilterEnabled(nextSushiMenuAllergenFilterEnabled);
      setSavedSnapshot(
        serializeFeatureSettingsDraft({
          flags: nextFlags,
          proLockedFeatureKeys,
          orderCooldownSeconds: nextOrderCooldownSeconds,
          operationLogRetentionDays: nextOperationLogRetentionDays,
          kitchenReadyAfterMinutes: nextKitchenReadyAfterMinutes,
          takeawayVatRate: nextTakeawayVatRate,
          guestOrderStop: nextGuestOrderStop,
          showSushiRoundSettings,
          sushiRoundOrderingEnabled: nextSushiRoundOrderingEnabled,
          sushiPerPersonPerRoundCap: nextSushiPerPersonPerRoundCap,
          sushiRoundConfirmTimeoutSeconds: nextSushiRoundConfirmTimeoutSeconds,
          sushiRoundCooldownSeconds: nextSushiRoundCooldownSeconds,
          sushiMenuVegetarianFilterEnabled: nextSushiMenuVegetarianFilterEnabled,
          sushiMenuAllergenFilterEnabled: nextSushiMenuAllergenFilterEnabled,
        }),
      );

      router.refresh();
      setSuccess(true);
      setTimeout(() => setSuccess(false), 3000);
    } catch {
      setError(t.saveFail);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div>
      {!embedded ? (
        <div className="mb-6">
          <h1 className="font-heading text-3xl text-brand-text">{t.title}</h1>
          <p className="mt-1 text-sm text-brand-text-muted">{t.desc}</p>
        </div>
      ) : null}

      {isSuspended ? (
        <p className="mesa-alert-warning mb-5 px-4 py-2.5 text-sm" role="status">
          {settingsCopy.restaurantSuspended}
        </p>
      ) : null}

      <form onSubmit={handleSave} className="space-y-6">
        {groupRestaurantFeaturesForFeatureSettings().map(({ module, features }) => (
          <section key={module.id}>
            <h2 className="mb-2 text-sm font-medium text-brand-text">{t[module.labelKey]}</h2>
            <div className="divide-y divide-brand-border rounded-xl border border-brand-border bg-brand-card">
              {features.map((def) => {
                const proLocked = def.premiumKey != null && proLockedFeatureKeys.includes(def.key);
                const parentKey = def.requiresFeatureKey;
                const parentOff =
                  parentKey != null &&
                  (!flags[parentKey] || proLockedFeatureKeys.includes(parentKey));
                const locked = proLocked || parentOff;
                const rowDisabled = locked || isSuspended;
                const nested = parentKey != null;

                return (
                  <Fragment key={def.key}>
                    <div
                      className={`px-4 py-4 transition-colors ${nested ? 'pl-8' : ''} ${
                        rowDisabled ? '' : 'hover:bg-brand-border/20'
                      }`}
                    >
                      <label
                        className={`flex select-none items-start gap-3 ${
                          rowDisabled ? 'cursor-default opacity-75' : 'cursor-pointer'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={rowDisabled}
                          checked={flags[def.key] && !locked}
                          onChange={(e) => {
                            const key = def.key as RestaurantFeatureKey;
                            const checked = e.target.checked;
                            setError('');
                            if (key === 'takeaway_ordering' && !checked && flags.takeaway_ordering) {
                              setTakeawayCloseConfirmOpen(true);
                              return;
                            }
                            setFlags((prev) => {
                              const next = { ...prev, [key]: checked };
                              if (key === 'menu_dish_video_enabled' && !checked) {
                                next.menu_dish_list_video_enabled = false;
                              }
                              return next;
                            });
                          }}
                          className="mt-0.5 rounded border-brand-border text-brand-gold focus:ring-brand-gold/40"
                        />
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-2 text-[15px] font-medium text-brand-text">
                            {t[def.labelKey]}
                            {def.premiumKey ? <ProFeatureBadge label={proBadgeLabel} /> : null}
                          </span>
                          <span className="mt-0.5 block text-[13px] text-brand-text-muted">
                            {t[def.descKey]}
                          </span>
                        </span>
                      </label>
                      {proLocked && def.premiumKey ? (
                        <div className="mt-1.5 pl-7">
                          <Link
                            href={dashboardStoreHref(storeSlug, `/upgrade?feature=${def.premiumKey}`)}
                            className="inline-flex items-center text-[13px] font-medium text-brand-gold underline-offset-4 hover:underline"
                          >
                            {t.proLockedHint} →
                          </Link>
                        </div>
                      ) : null}
                    </div>

                    {def.key === 'guest_order_stop_enabled' && flags.guest_order_stop_enabled ? (
                      <GuestOrderStopSettingsFields
                        copy={t}
                        value={guestOrderStop}
                        onChange={(next) => {
                          setError('');
                          setGuestOrderStop(next);
                        }}
                        businessHours={businessHours}
                        businessHoursHref={dashboardStoreHref(storeSlug, '/settings')}
                        disabled={isSuspended}
                        invalidTimeIndex={invalidStopTimeIndex}
                        onClearInvalid={() => setInvalidStopTimeIndex(null)}
                      />
                    ) : null}
                  </Fragment>
                );
              })}

              {module.id === 'kitchen' ? (
                <label className={`block px-4 py-4 ${isSuspended ? 'opacity-75' : ''}`}>
                  <span className="block text-[15px] font-medium text-brand-text">
                    {t.kitchenReadyAfterMinutes}
                  </span>
                  <span className="mt-0.5 mb-3 block text-[13px] text-brand-text-muted">
                    {t.kitchenReadyAfterMinutesDesc}
                  </span>
                  <div className="flex items-center gap-2">
                    <IntegerInput
                      disabled={isSuspended}
                      value={kitchenReadyAfterMinutes}
                      min={KITCHEN_READY_AFTER_MINUTES_MIN}
                      max={KITCHEN_READY_AFTER_MINUTES_MAX}
                      onChange={(next) => {
                        setError('');
                        setKitchenReadyAfterMinutes(next);
                      }}
                      className={FEATURES_INTEGER_INPUT}
                      aria-label={t.kitchenReadyAfterMinutes}
                    />
                    <span className="text-[13px] text-brand-text-muted">
                      {t.kitchenReadyAfterMinutesUnit}
                    </span>
                  </div>
                </label>
              ) : null}

              {module.id === 'ordering' ? (
                <label className={`block px-4 py-4 ${isSuspended ? 'opacity-75' : ''}`}>
                  <span className="block text-[15px] font-medium text-brand-text">
                    {t.orderCooldownSeconds}
                  </span>
                  <span className="mt-0.5 mb-3 block text-[13px] text-brand-text-muted">
                    {t.orderCooldownSecondsDesc}
                  </span>
                  <div className="flex items-center gap-2">
                    <IntegerInput
                      disabled={isSuspended}
                      value={orderCooldownSeconds}
                      min={ORDER_COOLDOWN_SECONDS_MIN}
                      max={ORDER_COOLDOWN_SECONDS_MAX}
                      onChange={(next) => {
                        setError('');
                        setOrderCooldownSeconds(next);
                      }}
                      className={FEATURES_INTEGER_INPUT}
                      aria-label={t.orderCooldownSeconds}
                    />
                    <span className="text-[13px] text-brand-text-muted">
                      {t.orderCooldownSecondsUnit}
                    </span>
                  </div>
                </label>
              ) : null}
            </div>
          </section>
        ))}

        {showSushiRoundSettings ? (
          <section>
            <h2 className="mb-2 text-sm font-medium text-brand-text">{t.moduleSushiRound}</h2>
            <div className="divide-y divide-brand-border rounded-xl border border-brand-border bg-brand-card">
              <label
                className={`flex select-none items-start gap-3 px-4 py-4 transition-colors ${
                  isSuspended ? 'cursor-default opacity-75' : 'cursor-pointer hover:bg-brand-border/20'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={isSuspended}
                  checked={sushiRoundOrderingEnabled}
                  onChange={(e) => {
                    setError('');
                    setSushiRoundOrderingEnabled(e.target.checked);
                  }}
                  className="mt-0.5 rounded border-brand-border text-brand-gold focus:ring-brand-gold/40"
                />
                <span className="min-w-0">
                  <span className="block text-[15px] font-medium text-brand-text">
                    {t.sushiRoundOrderingEnabled}
                  </span>
                  <span className="mt-0.5 block text-[13px] text-brand-text-muted">
                    {t.sushiRoundOrderingEnabledDesc}
                  </span>
                </span>
              </label>

              {sushiRoundOrderingEnabled ? (
                <div
                  className={`divide-y divide-brand-border/70 bg-brand-bg/40 pl-8 pr-4 ${
                    isSuspended ? 'opacity-75' : ''
                  }`}
                >
                  <label className="block py-4">
                    <span className="block text-[15px] font-medium text-brand-text">
                      {t.sushiPerPersonPerRoundCap}
                    </span>
                    <span className="mt-0.5 mb-3 block text-[13px] text-brand-text-muted">
                      {t.sushiPerPersonPerRoundCapDesc}
                    </span>
                    <div className="flex items-center gap-2">
                      <IntegerInput
                        disabled={isSuspended}
                        value={sushiPerPersonPerRoundCap}
                        min={SUSHI_PER_PERSON_PER_ROUND_CAP_MIN}
                        max={SUSHI_PER_PERSON_PER_ROUND_CAP_MAX}
                        onChange={(next) => {
                          setError('');
                          setSushiPerPersonPerRoundCap(next);
                        }}
                        className={FEATURES_INTEGER_INPUT}
                        aria-label={t.sushiPerPersonPerRoundCap}
                      />
                      <span className="text-[13px] text-brand-text-muted">
                        {t.sushiPerPersonPerRoundCapUnit}
                      </span>
                    </div>
                  </label>

                  <label className="block py-4">
                    <span className="block text-[15px] font-medium text-brand-text">
                      {t.sushiRoundConfirmTimeoutSeconds}
                    </span>
                    <span className="mt-0.5 mb-3 block text-[13px] text-brand-text-muted">
                      {t.sushiRoundConfirmTimeoutSecondsDesc}
                    </span>
                    <div className="flex items-center gap-2">
                      <IntegerInput
                        disabled={isSuspended}
                        value={sushiRoundConfirmTimeoutSeconds}
                        min={SUSHI_ROUND_CONFIRM_TIMEOUT_SECONDS_MIN}
                        max={SUSHI_ROUND_CONFIRM_TIMEOUT_SECONDS_MAX}
                        onChange={(next) => {
                          setError('');
                          setSushiRoundConfirmTimeoutSeconds(next);
                        }}
                        className={FEATURES_INTEGER_INPUT}
                        aria-label={t.sushiRoundConfirmTimeoutSeconds}
                      />
                      <span className="text-[13px] text-brand-text-muted">
                        {t.sushiRoundConfirmTimeoutSecondsUnit}
                      </span>
                    </div>
                  </label>

                  <label className="block py-4">
                    <span className="block text-[15px] font-medium text-brand-text">
                      {t.sushiRoundCooldownSeconds}
                    </span>
                    <span className="mt-0.5 mb-3 block text-[13px] text-brand-text-muted">
                      {t.sushiRoundCooldownSecondsDesc}
                    </span>
                    <div className="flex items-center gap-2">
                      <IntegerInput
                        disabled={isSuspended}
                        value={sushiRoundCooldownSeconds}
                        min={SUSHI_ROUND_COOLDOWN_SECONDS_MIN}
                        max={SUSHI_ROUND_COOLDOWN_SECONDS_MAX}
                        onChange={(next) => {
                          setError('');
                          setSushiRoundCooldownSeconds(next);
                        }}
                        className={FEATURES_INTEGER_INPUT}
                        aria-label={t.sushiRoundCooldownSeconds}
                      />
                      <span className="text-[13px] text-brand-text-muted">
                        {t.sushiRoundCooldownSecondsUnit}
                      </span>
                    </div>
                  </label>
                </div>
              ) : null}

              <label
                className={`flex select-none items-start gap-3 px-4 py-4 transition-colors ${
                  isSuspended ? 'cursor-default opacity-75' : 'cursor-pointer hover:bg-brand-border/20'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={isSuspended}
                  checked={sushiMenuVegetarianFilterEnabled}
                  onChange={(e) => {
                    setError('');
                    setSushiMenuVegetarianFilterEnabled(e.target.checked);
                  }}
                  className="mt-0.5 rounded border-brand-border text-brand-gold focus:ring-brand-gold/40"
                />
                <span className="min-w-0">
                  <span className="block text-[15px] font-medium text-brand-text">
                    {t.sushiMenuVegetarianFilterEnabled}
                  </span>
                  <span className="mt-0.5 block text-[13px] text-brand-text-muted">
                    {t.sushiMenuVegetarianFilterEnabledDesc}
                  </span>
                </span>
              </label>

              <label
                className={`flex select-none items-start gap-3 px-4 py-4 transition-colors ${
                  isSuspended ? 'cursor-default opacity-75' : 'cursor-pointer hover:bg-brand-border/20'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={isSuspended}
                  checked={sushiMenuAllergenFilterEnabled}
                  onChange={(e) => {
                    setError('');
                    setSushiMenuAllergenFilterEnabled(e.target.checked);
                  }}
                  className="mt-0.5 rounded border-brand-border text-brand-gold focus:ring-brand-gold/40"
                />
                <span className="min-w-0">
                  <span className="block text-[15px] font-medium text-brand-text">
                    {t.sushiMenuAllergenFilterEnabled}
                  </span>
                  <span className="mt-0.5 block text-[13px] text-brand-text-muted">
                    {t.sushiMenuAllergenFilterEnabledDesc}
                  </span>
                </span>
              </label>
            </div>
          </section>
        ) : null}

        <section>
          <h2 className="mb-2 text-sm font-medium text-brand-text">{t.moduleCheckoutTakeaway}</h2>
          <div className="rounded-xl border border-brand-border bg-brand-card px-4 py-4">
            <label className={`block ${isSuspended ? 'opacity-75' : ''}`}>
              <span className="block text-[15px] font-medium text-brand-text">
                {t.takeawayVatRate}
              </span>
              <span className="mt-0.5 mb-3 block text-[13px] text-brand-text-muted">
                {t.takeawayVatRateDesc}
              </span>
              <div className="flex items-center gap-2">
                <IntegerInput
                  disabled={isSuspended}
                  value={takeawayVatRate}
                  min={0}
                  max={100}
                  onChange={(next) => {
                    setError('');
                    setTakeawayVatRate(next);
                  }}
                  className={FEATURES_INTEGER_INPUT}
                  aria-label={t.takeawayVatRate}
                />
                <span className="text-[13px] text-brand-text-muted">%</span>
              </div>
            </label>
          </div>
        </section>

        <section>
          <h2 className="mb-2 text-sm font-medium text-brand-text">{t.moduleOperationLogs}</h2>
          <div className="rounded-xl border border-brand-border bg-brand-card px-4 py-4">
            <label className={`block ${isSuspended ? 'opacity-75' : ''}`}>
              <span className="block text-[15px] font-medium text-brand-text">
                {t.operationLogRetentionDays}
              </span>
              <span className="mt-0.5 mb-3 block text-[13px] text-brand-text-muted">
                {t.operationLogRetentionDaysDesc}
              </span>
              <div className="flex items-center gap-2">
                <IntegerInput
                  disabled={isSuspended}
                  value={operationLogRetentionDays}
                  min={OPERATION_LOG_RETENTION_DAYS_MIN}
                  max={OPERATION_LOG_RETENTION_DAYS_MAX}
                  onChange={(next) => {
                    setError('');
                    setOperationLogRetentionDays(next);
                  }}
                  className={FEATURES_INTEGER_INPUT}
                  aria-label={t.operationLogRetentionDays}
                />
                <span className="text-[13px] text-brand-text-muted">
                  {t.operationLogRetentionDaysUnit}
                </span>
              </div>
            </label>
          </div>
        </section>

        <SettingsStickySaveBar
          isDirty={isDirty}
          saving={saving}
          disabled={isSuspended}
          error={error}
          success={success}
          saveLabel={t.save}
          savedLabel={t.saved}
          unsavedLabel={settingsCopy.unsavedChanges}
        />
      </form>

      <ConfirmModal
        open={takeawayCloseConfirmOpen}
        onClose={() => setTakeawayCloseConfirmOpen(false)}
        title={t.takeawayCloseConfirmTitle}
        message={t.takeawayCloseConfirmBody}
        cancelLabel={t.takeawayCloseConfirmCancel}
        confirmLabel={t.takeawayCloseConfirmOk}
        variant="danger"
        onConfirm={() => {
          setFlags((prev) => ({ ...prev, takeaway_ordering: false }));
          setTakeawayCloseConfirmOpen(false);
        }}
      />
    </div>
  );
}
