'use client';

import Link from 'next/link';
import { IntegerInput } from '@/components/ui/IntegerInput';
import { TimeHmInput } from '@/components/ui/TimeHmInput';
import { FEATURES_INTEGER_INPUT } from '@/components/dashboard/feature-settings-control-chrome';
import {
  GUEST_ORDER_STOP_AFTER_CLOSE_MINUTES_MAX,
  GUEST_ORDER_STOP_AFTER_CLOSE_MINUTES_MIN,
  describeGuestOrderStopCoverage,
  type GuestOrderStopConfig,
} from '@/lib/guest-order-stop';
import type { RestaurantBusinessHours } from '@/lib/restaurant-business-hours';
import { normalizeHmInput } from '@/lib/number-input';

type Copy = {
  guestOrderStopTimes: string;
  guestOrderStopTimesDesc: string;
  guestOrderStopTimesEmpty: string;
  guestOrderStopTimeInvalid: string;
  guestOrderStopAddTime: string;
  guestOrderStopRemoveTime: string;
  guestOrderStopAfterClose: string;
  guestOrderStopAfterCloseDesc: string;
  guestOrderStopAfterCloseUnit: string;
  guestOrderStopNoHours: string;
  guestOrderStopNoHoursLink: string;
  guestOrderStopEffective: string;
  guestOrderStopUnusedTimes: string;
};

type Props = {
  copy: Copy;
  value: GuestOrderStopConfig;
  onChange: (next: GuestOrderStopConfig) => void;
  /** Saved guest business hours — the gate's windows; edited on the storefront settings page. */
  businessHours: RestaurantBusinessHours;
  businessHoursHref: string;
  disabled?: boolean;
  invalidTimeIndex?: number | null;
  onClearInvalid?: () => void;
};

/** Sole feature-settings editor for guest order-stop times + post-close grace. */
export function GuestOrderStopSettingsFields({
  copy,
  value,
  onChange,
  businessHours,
  businessHoursHref,
  disabled = false,
  invalidTimeIndex = null,
  onClearInvalid,
}: Props) {
  const normalizedPreviewConfig: GuestOrderStopConfig = {
    ...value,
    times: value.times.map((t) => normalizeHmInput(t) ?? t),
  };
  const coverage = describeGuestOrderStopCoverage({
    config: normalizedPreviewConfig,
    businessHours,
  });
  const afterCloseHours = Math.round(value.afterCloseMinutes / 60);
  const isEmpty = value.times.length === 0;

  const setTimeAt = (index: number, raw: string) => {
    onClearInvalid?.();
    const times = value.times.map((t, i) => (i === index ? raw : t));
    onChange({ ...value, times });
  };

  const removeAt = (index: number) => {
    onClearInvalid?.();
    onChange({ ...value, times: value.times.filter((_, i) => i !== index) });
  };

  const addTime = () => {
    onClearInvalid?.();
    onChange({ ...value, times: [...value.times, ''] });
  };

  return (
    <div className="space-y-4 bg-brand-bg/40 py-4 pl-8 pr-4">
      {coverage.hasBusinessHours ? null : (
        <p role="alert" className="mesa-alert-warning px-3 py-2.5 text-[13px]">
          {copy.guestOrderStopNoHours}{' '}
          <Link href={businessHoursHref} className="font-medium text-brand-gold underline-offset-4 hover:underline">
            {copy.guestOrderStopNoHoursLink}
          </Link>
        </p>
      )}
      <div>
        <span className="block text-[15px] font-medium text-brand-text">{copy.guestOrderStopTimes}</span>
        <span className="mt-0.5 mb-3 block text-[13px] text-brand-text-muted">
          {copy.guestOrderStopTimesDesc}
        </span>
        {isEmpty ? (
          <p className="mb-2.5 text-[13px] text-brand-text-muted">{copy.guestOrderStopTimesEmpty}</p>
        ) : (
          <ul className="mb-2.5 space-y-2">
            {value.times.map((time, index) => {
              const normalized = normalizeHmInput(time);
              const formatInvalid = time.trim().length > 0 && !normalized;
              const rowInvalid = formatInvalid || invalidTimeIndex === index;
              return (
                <li
                  key={`stop-time-${index}`}
                  className={`flex flex-wrap items-end gap-2 rounded-xl border bg-brand-card px-3 py-2.5 ${
                    rowInvalid
                      ? 'border-red-500/60 bg-red-500/5'
                      : 'border-brand-border/80'
                  }`}
                >
                  <TimeHmInput
                    compact
                    disabled={disabled}
                    label={copy.guestOrderStopTimes}
                    value={time}
                    onChange={(next) => setTimeAt(index, next)}
                    aria-label={`${copy.guestOrderStopTimes} ${index + 1}`}
                  />
                  <button
                    type="button"
                    disabled={disabled}
                    className="pb-1.5 text-[12px] font-medium text-brand-text-muted hover:text-brand-text hover:underline disabled:cursor-default disabled:opacity-50"
                    onClick={() => removeAt(index)}
                  >
                    {copy.guestOrderStopRemoveTime}
                  </button>
                  {rowInvalid ? (
                    <span className="mesa-text-danger w-full text-[12px]" role="alert">
                      {copy.guestOrderStopTimeInvalid}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {coverage.unusedTimes.length ? (
          <p role="alert" className="mesa-text-warning mb-2.5 text-[12px]">
            {copy.guestOrderStopUnusedTimes.replace('{times}', coverage.unusedTimes.join(', '))}
          </p>
        ) : null}
        <button
          type="button"
          disabled={disabled}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-brand-gold/70 px-3 py-2.5 text-sm text-brand-gold hover:bg-brand-gold/10 disabled:cursor-default disabled:opacity-50"
          onClick={addTime}
        >
          <span aria-hidden>+</span>
          {copy.guestOrderStopAddTime}
        </button>
      </div>

      {coverage.windows.length ? (
        <div className="border-t border-brand-border/70 pt-3">
          <span className="block text-[13px] font-medium text-brand-text">
            {copy.guestOrderStopEffective}
          </span>
          <ul className="mt-1.5 space-y-0.5 text-[13px] tabular-nums text-brand-text-muted">
            {coverage.windows.map((w) => (
              <li key={`${w.open}-${w.close}`}>
                {w.open}–{w.close} → <span className="text-brand-text">{w.stopAt}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <label className="block border-t border-brand-border/70 pt-3">
        <span className="block text-[13px] font-medium text-brand-text">
          {copy.guestOrderStopAfterClose}
        </span>
        <span className="mt-0.5 mb-2 block text-[12px] text-brand-text-muted">
          {copy.guestOrderStopAfterCloseDesc}
        </span>
        <div className="flex items-center gap-2">
          <IntegerInput
            disabled={disabled}
            value={afterCloseHours}
            min={GUEST_ORDER_STOP_AFTER_CLOSE_MINUTES_MIN / 60}
            max={GUEST_ORDER_STOP_AFTER_CLOSE_MINUTES_MAX / 60}
            onChange={(hours) =>
              onChange({
                ...value,
                afterCloseMinutes: Math.round(hours) * 60,
              })
            }
            className={FEATURES_INTEGER_INPUT}
            aria-label={copy.guestOrderStopAfterClose}
          />
          <span className="text-[13px] text-brand-text-muted">{copy.guestOrderStopAfterCloseUnit}</span>
        </div>
      </label>
    </div>
  );
}
