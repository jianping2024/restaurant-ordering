'use client';

import { restaurantApiPath } from '@/lib/dashboard-store-routes';
import { useDashboardStore } from '@/components/dashboard/DashboardStoreProvider';
import { useEffect, useMemo, useState } from 'react';
import { holdWebAppReload } from '@mesa/shared/web-app-build-reconcile';
import { useRouter } from 'next/navigation';
import { RESTAURANT_COUNTRY_OPTIONS, readGeoOrderRestrictionEnabled, type RestaurantCountryCode } from '@mesa/shared';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { NativeSelect } from '@/components/ui/NativeSelect';
import type { RestaurantSettingsProfile } from '@/types';
import { useLanguage } from '@/components/providers/LanguageProvider';
import { getMessages } from '@/lib/i18n/messages';
import {
  getBrowserPositionForGeoFence,
  isGeoPermissionDeniedError,
} from '@/lib/browser-geolocation';
import {
  MAX_ORDER_RADIUS_METERS,
  MIN_ORDER_RADIUS_METERS,
  normalizeOrderRadiusMeters,
  parseOrderRadiusInput,
} from '@/lib/order-radius';
import {
  RestaurantStorefrontSettingsSection,
  restaurantStorefrontDraftFromProfile,
} from '@/components/dashboard/RestaurantStorefrontSettingsSection';
import { ClearBusinessDataSection } from '@/components/dashboard/ClearBusinessDataSection';
import {
  findInvalidRestaurantHoursWindow,
  normalizeRestaurantBusinessHours,
  type InvalidRestaurantHoursWindow,
  type RestaurantBusinessHours,
  type RestaurantWeekdayKey,
} from '@/lib/restaurant-business-hours';
import {
  RESTAURANT_TIMEZONES,
  suggestRestaurantTimeZoneFromGeo,
  type RestaurantTimeZone,
} from '@/lib/zoned-time';

type SettingsFormFields = {
  name: string;
  address: string;
  phone: string;
  countryCode: RestaurantCountryCode;
  timezone: RestaurantTimeZone;
  geo_latitude: string;
  geo_longitude: string;
  order_radius_meters: string;
  geoOrderRestrictionEnabled: boolean;
};

type SettingsFieldErrors = {
  name?: string;
  geo?: string;
  orderRadius?: string;
  hours?: string;
};

function serializeSettingsDraft(
  fields: SettingsFormFields,
  intro: { pt: string; en: string; zh: string },
  hours: RestaurantBusinessHours,
): string {
  return JSON.stringify({
    name: fields.name.trim(),
    address: fields.address.trim(),
    phone: fields.phone.trim(),
    countryCode: fields.countryCode,
    timezone: fields.timezone,
    geo_latitude: fields.geo_latitude.trim(),
    geo_longitude: fields.geo_longitude.trim(),
    order_radius_meters: fields.order_radius_meters.trim(),
    geoOrderRestrictionEnabled: fields.geoOrderRestrictionEnabled,
    intro: { pt: intro.pt, en: intro.en, zh: intro.zh },
    // Normalizing drops a half-typed row, which would hide it as "nothing changed".
    hours: findInvalidRestaurantHoursWindow(hours) ? hours : normalizeRestaurantBusinessHours(hours),
  });
}

export function SettingsForm({
  restaurant,
  embedded,
  isOwner = false,
}: {
  restaurant: RestaurantSettingsProfile;
  embedded?: boolean;
  /** Backend owner (`restaurants.owner_id`) only — clear business data gate. */
  isOwner?: boolean;
}) {
  const { slug: storeSlug } = useDashboardStore();
  const router = useRouter();
  const { lang } = useLanguage();
  const t = getMessages(lang).settings;
  const hasStoredCoordinates =
    restaurant.geo_latitude != null && restaurant.geo_longitude != null;
  const storefrontSeed = restaurantStorefrontDraftFromProfile(restaurant);
  const initialForm: SettingsFormFields = {
    name: restaurant.name,
    address: restaurant.address || '',
    phone: restaurant.phone || '',
    countryCode: (restaurant.country_code || 'PT') as RestaurantCountryCode,
    timezone: restaurant.timezone,
    geo_latitude: restaurant.geo_latitude != null ? String(restaurant.geo_latitude) : '',
    geo_longitude: restaurant.geo_longitude != null ? String(restaurant.geo_longitude) : '',
    order_radius_meters: String(normalizeOrderRadiusMeters(restaurant.order_radius_meters)),
    geoOrderRestrictionEnabled: readGeoOrderRestrictionEnabled(
      restaurant.feature_flags,
      hasStoredCoordinates,
    ),
  };
  const [form, setForm] = useState<SettingsFormFields>(initialForm);
  const [intro, setIntro] = useState(storefrontSeed.intro);
  const [hours, setHours] = useState(storefrontSeed.hours);
  const [logoUrl, setLogoUrl] = useState(storefrontSeed.logoUrl);
  const [coverUrl, setCoverUrl] = useState(storefrontSeed.coverUrl);
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    serializeSettingsDraft(initialForm, storefrontSeed.intro, storefrontSeed.hours),
  );
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<SettingsFieldErrors>({});
  const [invalidHoursTarget, setInvalidHoursTarget] = useState<InvalidRestaurantHoursWindow | null>(
    null,
  );

  const currentSnapshot = useMemo(
    () => serializeSettingsDraft(form, intro, hours),
    [form, intro, hours],
  );
  const isDirty = currentSnapshot !== savedSnapshot;

  useEffect(() => {
    if (!isDirty) return;
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    const releaseReload = holdWebAppReload();
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      releaseReload();
    };
  }, [isDirty]);

  const weekdayLabels: Record<RestaurantWeekdayKey, string> = {
    '1': t.storefrontWeekday1,
    '2': t.storefrontWeekday2,
    '3': t.storefrontWeekday3,
    '4': t.storefrontWeekday4,
    '5': t.storefrontWeekday5,
    '6': t.storefrontWeekday6,
    '7': t.storefrontWeekday7,
  };

  const formatInvalidHoursMessage = (invalid: InvalidRestaurantHoursWindow): string => {
    const dayLabel = weekdayLabels[invalid.day];
    const template =
      invalid.reason === 'same_time' ? t.storefrontHoursSameTime : t.storefrontHoursIncomplete;
    return template.replace('{day}', dayLabel);
  };

  const clearFieldError = (field: keyof SettingsFieldErrors) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
    if (field === 'hours') setInvalidHoursTarget(null);
  };

  const timeZoneLabel: Record<RestaurantTimeZone, string> = {
    'Europe/Lisbon': t.timezoneLisbon,
    'Atlantic/Azores': t.timezoneAzores,
    'Atlantic/Madeira': t.timezoneMadeira,
  };
  const suggestedTimeZone = suggestRestaurantTimeZoneFromGeo(
    form.geo_latitude.trim() === '' ? null : Number(form.geo_latitude),
    form.geo_longitude.trim() === '' ? null : Number(form.geo_longitude),
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess(false);
    setInvalidHoursTarget(null);

    const nextFieldErrors: SettingsFieldErrors = {};
    if (!form.name.trim()) {
      nextFieldErrors.name = t.nameEmpty;
    }

    const hasLat = form.geo_latitude.trim() !== '';
    const hasLng = form.geo_longitude.trim() !== '';
    const latitude = hasLat ? Number(form.geo_latitude) : null;
    const longitude = hasLng ? Number(form.geo_longitude) : null;
    if (
      hasLat !== hasLng ||
      (latitude != null && (!Number.isFinite(latitude) || latitude < -90 || latitude > 90)) ||
      (longitude != null && (!Number.isFinite(longitude) || longitude < -180 || longitude > 180))
    ) {
      nextFieldErrors.geo = t.geoInvalid;
    } else if (form.geoOrderRestrictionEnabled && (latitude == null || longitude == null)) {
      nextFieldErrors.geo = t.geoRestrictionCoordsRequired;
    }

    const orderRadiusMeters = parseOrderRadiusInput(form.order_radius_meters);
    if (orderRadiusMeters == null) {
      nextFieldErrors.orderRadius = t.orderRadiusInvalid
        .replace('{min}', String(MIN_ORDER_RADIUS_METERS))
        .replace('{max}', String(MAX_ORDER_RADIUS_METERS));
    }

    const invalidHours = findInvalidRestaurantHoursWindow(hours);
    if (invalidHours) {
      nextFieldErrors.hours = formatInvalidHoursMessage(invalidHours);
      setInvalidHoursTarget(invalidHours);
    }

    setFieldErrors(nextFieldErrors);
    const firstError =
      nextFieldErrors.name ||
      nextFieldErrors.hours ||
      nextFieldErrors.geo ||
      nextFieldErrors.orderRadius;
    if (firstError) {
      setError(firstError);
      return;
    }

    const normalizedHours = normalizeRestaurantBusinessHours(hours);
    const nextFields: SettingsFormFields = {
      ...form,
      name: form.name.trim(),
      address: form.address.trim(),
      phone: form.phone.trim(),
      geo_latitude: form.geo_latitude.trim(),
      geo_longitude: form.geo_longitude.trim(),
      order_radius_meters: String(orderRadiusMeters!),
    };

    setSaving(true);
    try {
      const payload = {
        name: nextFields.name,
        address: nextFields.address,
        phone: nextFields.phone,
        countryCode: nextFields.countryCode,
        timezone: nextFields.timezone,
        geo_latitude: nextFields.geo_latitude,
        geo_longitude: nextFields.geo_longitude,
        order_radius_meters: nextFields.order_radius_meters,
        geo_order_restriction_enabled: nextFields.geoOrderRestrictionEnabled,
        business_hours: normalizedHours,
        storefront_intro: intro,
      };
      const res = await fetch(restaurantApiPath(storeSlug, '/settings'), {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as {
          error?: string;
          detail?: InvalidRestaurantHoursWindow;
        };
        if (json.error === 'name_required') {
          setFieldErrors({ name: t.nameEmpty });
          setError(t.nameEmpty);
        } else if (json.error === 'restaurant_suspended') {
          setError(t.restaurantSuspended);
        } else if (json.error === 'migration_required') {
          setError(t.migrationRequired);
        } else if (json.error === 'geo_invalid') {
          setFieldErrors({ geo: t.geoInvalid });
          setError(t.geoInvalid);
        } else if (json.error === 'geo_coords_required') {
          setFieldErrors({ geo: t.geoRestrictionCoordsRequired });
          setError(t.geoRestrictionCoordsRequired);
        } else if (json.error === 'order_radius_invalid') {
          const msg = t.orderRadiusInvalid
            .replace('{min}', String(MIN_ORDER_RADIUS_METERS))
            .replace('{max}', String(MAX_ORDER_RADIUS_METERS));
          setFieldErrors({ orderRadius: msg });
          setError(msg);
        } else if (json.error === 'business_hours_invalid') {
          const detail = json.detail;
          if (detail) {
            setInvalidHoursTarget(detail);
            const msg = formatInvalidHoursMessage(detail);
            setFieldErrors({ hours: msg });
            setError(msg);
          } else {
            const msg = t.storefrontHoursInvalid.replace('{day}', '');
            setFieldErrors({ hours: msg });
            setError(msg);
          }
        } else if (json.error === 'invalid_country_code') {
          setError(t.countryCodeInvalid);
        } else if (json.error === 'invalid_timezone') {
          setError(t.timezoneInvalid);
        } else {
          setError(t.saveFail);
        }
        return;
      }

      setForm(nextFields);
      setHours(normalizedHours);
      setSavedSnapshot(serializeSettingsDraft(nextFields, intro, normalizedHours));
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
      {!embedded && (
        <div className="mb-6">
          <h1 className="font-heading text-3xl text-brand-text">{t.title}</h1>
          <p className="text-brand-text-muted text-sm mt-1">{t.desc}</p>
        </div>
      )}

      <form onSubmit={handleSave} className="w-full space-y-4">
        <div className="rounded-2xl border border-brand-border bg-brand-card p-6">
          <div className="space-y-5">
            <Input
              label={t.name}
              value={form.name}
              error={fieldErrors.name}
              onChange={(e) => {
                setForm((f) => ({ ...f, name: e.target.value }));
                clearFieldError('name');
              }}
              placeholder="Casa Portuguesa"
            />

            <div>
              <label className="mb-1.5 block text-sm font-medium text-brand-text-muted">{t.slug}</label>
              <div className="rounded-lg border border-brand-border bg-brand-bg px-4 py-2.5 text-sm text-brand-text-muted">
                {restaurant.slug}
              </div>
              <p className="mt-1 text-[13px] text-brand-text-muted">{t.slugTip}</p>
            </div>

            <Input
              label={t.address}
              value={form.address}
              onChange={(e) => setForm((f) => ({ ...f, address: e.target.value }))}
              placeholder="Rua da Alegria 123, Lisboa"
            />

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Input
                label={t.phone}
                value={form.phone}
                onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
                placeholder="+351 21 123 4567"
              />
              <div>
                <label className="mb-1.5 block text-sm font-medium text-brand-text-muted">
                  {t.countryCode}
                </label>
                <NativeSelect
                  variant="field"
                  className="bg-brand-bg"
                  value={form.countryCode}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      countryCode: e.target.value as RestaurantCountryCode,
                    }))
                  }
                >
                  {RESTAURANT_COUNTRY_OPTIONS.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.label}
                    </option>
                  ))}
                </NativeSelect>
                <p className="mt-1 text-[13px] text-brand-text-muted">{t.countryCodeHint}</p>
              </div>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-brand-text-muted">
                  {t.timezone}
                </label>
                <NativeSelect
                  variant="field"
                  className="bg-brand-bg"
                  value={form.timezone}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, timezone: e.target.value as RestaurantTimeZone }))
                  }
                >
                  {RESTAURANT_TIMEZONES.map((tz) => (
                    <option key={tz} value={tz}>
                      {timeZoneLabel[tz]}
                    </option>
                  ))}
                </NativeSelect>
                <p className="mt-1 text-[13px] text-brand-text-muted">{t.timezoneHint}</p>
                {suggestedTimeZone && suggestedTimeZone !== form.timezone ? (
                  <p className="mt-1.5 flex flex-wrap items-center gap-2 text-[13px] text-brand-gold" role="status">
                    {t.timezoneGeoSuggest.replace('{zone}', timeZoneLabel[suggestedTimeZone])}
                    <button
                      type="button"
                      className="underline underline-offset-2"
                      onClick={() => setForm((f) => ({ ...f, timezone: suggestedTimeZone }))}
                    >
                      {t.timezoneUseSuggestion}
                    </button>
                  </p>
                ) : null}
              </div>
            </div>

            <RestaurantStorefrontSettingsSection
              logoUrl={logoUrl}
              coverUrl={coverUrl}
              intro={intro}
              hours={hours}
              hoursError={fieldErrors.hours}
              invalidHoursTarget={invalidHoursTarget}
              onIntroChange={setIntro}
              onHoursChange={(nextHours) => {
                setHours(nextHours);
                clearFieldError('hours');
              }}
              onImageUrlChange={(kind, url) => {
                if (kind === 'logo') setLogoUrl(url);
                else setCoverUrl(url);
              }}
              copy={{
                storefrontSectionTitle: t.storefrontSectionTitle,
                storefrontSectionDesc: t.storefrontSectionDesc,
                logo: t.storefrontLogo,
                cover: t.storefrontCover,
                upload: t.storefrontUpload,
                removeImage: t.storefrontRemoveImage,
                imageUploading: t.storefrontImageUploading,
                imageFail: t.storefrontImageFail,
                imageTooLarge: t.storefrontImageTooLarge,
                imageInstantSaveHint: t.storefrontImageInstantSaveHint,
                introPt: t.storefrontIntroPt,
                introEn: t.storefrontIntroEn,
                introZh: t.storefrontIntroZh,
                introHint: t.storefrontIntroHint,
                hoursTitle: t.storefrontHoursTitle,
                hoursHint: t.storefrontHoursHint,
                hoursOpen: t.storefrontHoursOpen,
                hoursClose: t.storefrontHoursClose,
                hoursClosed: t.storefrontHoursClosed,
                hoursOpenDay: t.storefrontHoursOpenDay,
                hoursAddWindow: t.storefrontHoursAddWindow,
                hoursRemoveWindow: t.storefrontHoursRemoveWindow,
                hoursApplyWeekdays: t.storefrontHoursApplyWeekdays,
                hoursApplyAll: t.storefrontHoursApplyAll,
                hoursApplyMondayClosedHint: t.storefrontHoursApplyMondayClosedHint,
                weekdayLabels,
              }}
            />

            <fieldset className="space-y-3 rounded-xl border border-brand-border/70 bg-brand-bg/40 p-4">
              <legend className="px-1 text-sm font-medium text-brand-text">{t.geoSectionTitle}</legend>
              <label className="flex cursor-pointer select-none items-start gap-3">
                <input
                  type="checkbox"
                  checked={form.geoOrderRestrictionEnabled}
                  onChange={(e) => {
                    setForm((f) => ({ ...f, geoOrderRestrictionEnabled: e.target.checked }));
                    clearFieldError('geo');
                  }}
                  className="mt-0.5 rounded border-brand-border text-brand-gold focus:ring-brand-gold/40"
                />
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-brand-text">
                    {t.geoRestrictionEnabled}
                  </span>
                  <span className="mt-0.5 block text-[13px] leading-relaxed text-brand-text-muted">
                    {t.geoRestrictionEnabledDesc}
                  </span>
                </span>
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Input
                  label={t.geoLatitude}
                  value={form.geo_latitude}
                  onChange={(e) => {
                    setForm((f) => ({ ...f, geo_latitude: e.target.value }));
                    clearFieldError('geo');
                  }}
                  placeholder="38.7223"
                />
                <Input
                  label={t.geoLongitude}
                  value={form.geo_longitude}
                  onChange={(e) => {
                    setForm((f) => ({ ...f, geo_longitude: e.target.value }));
                    clearFieldError('geo');
                  }}
                  placeholder="-9.1393"
                />
              </div>
              {fieldErrors.geo ? (
                <p className="mesa-text-danger text-[13px]" role="alert">
                  {fieldErrors.geo}
                </p>
              ) : null}
              <p className="text-[13px] leading-relaxed text-brand-text-muted">{t.geoHint}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                loading={locating}
                disabled={locating}
                onClick={async () => {
                  if (!navigator.geolocation) {
                    setError(t.geoLocateFail);
                    return;
                  }
                  setLocating(true);
                  setError('');
                  try {
                    const position = await getBrowserPositionForGeoFence();
                    setForm((prev) => ({
                      ...prev,
                      geo_latitude: position.coords.latitude.toFixed(6),
                      geo_longitude: position.coords.longitude.toFixed(6),
                    }));
                    clearFieldError('geo');
                  } catch (err) {
                    setError(isGeoPermissionDeniedError(err) ? t.geoLocateDenied : t.geoLocateFail);
                  } finally {
                    setLocating(false);
                  }
                }}
              >
                {t.useCurrentLocation}
              </Button>
              <Input
                label={t.orderRadiusMeters}
                type="number"
                min={MIN_ORDER_RADIUS_METERS}
                max={MAX_ORDER_RADIUS_METERS}
                step={1}
                inputMode="numeric"
                value={form.order_radius_meters}
                error={fieldErrors.orderRadius}
                onChange={(e) => {
                  setForm((f) => ({ ...f, order_radius_meters: e.target.value }));
                  clearFieldError('orderRadius');
                }}
                placeholder={String(MIN_ORDER_RADIUS_METERS)}
              />
              <p className="text-[13px] text-brand-text-muted">
                {t.orderRadiusHint
                  .replace('{min}', String(MIN_ORDER_RADIUS_METERS))
                  .replace('{max}', String(MAX_ORDER_RADIUS_METERS))}
              </p>
            </fieldset>
          </div>
        </div>

        <div className="sticky bottom-0 z-20 flex flex-wrap items-center justify-end gap-2 rounded-2xl border border-brand-border bg-brand-card/95 px-4 py-3 shadow-lg backdrop-blur sm:gap-3">
          {error ? (
            <p className="mesa-alert-danger order-first mr-auto w-full px-3 py-1.5 text-sm sm:w-auto" role="alert">
              {error}
            </p>
          ) : null}
          {!error && success ? (
            <p className="order-first mr-auto w-full rounded-lg border border-green-400/20 bg-green-400/10 px-3 py-1.5 text-sm text-green-400 sm:w-auto" role="status">
              ✓ {t.saved}
            </p>
          ) : null}
          {!error && !success && isDirty ? (
            <p className="order-first mr-auto w-full text-sm font-medium text-brand-gold sm:w-auto" role="status">
              {t.unsavedChanges}
            </p>
          ) : null}
          <Button
            type="submit"
            loading={saving}
            disabled={saving || !isDirty}
            className="w-full sm:w-auto"
          >
            {t.save}
          </Button>
        </div>
      </form>

      <ClearBusinessDataSection
        slug={restaurant.slug}
        isOwner={isOwner}
        copy={{
          title: t.clearBusinessDataTitle,
          desc: t.clearBusinessDataDesc,
          slugLabel: t.clearBusinessDataSlugLabel,
          slugPlaceholder: t.clearBusinessDataSlugPlaceholder,
          openConfirm: t.clearBusinessDataOpenConfirm,
          confirmTitle: t.clearBusinessDataConfirmTitle,
          confirmMessage: t.clearBusinessDataConfirmMessage,
          confirmLabel: t.clearBusinessDataConfirmLabel,
          cancelLabel: t.clearBusinessDataCancel,
          success: t.clearBusinessDataSuccess,
          fail: t.clearBusinessDataFail,
          slugMismatch: t.clearBusinessDataSlugMismatch,
          ownerOnly: t.clearBusinessDataOwnerOnly,
        }}
      />
    </div>
  );
}
