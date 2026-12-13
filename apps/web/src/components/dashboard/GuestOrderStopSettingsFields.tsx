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
};

/** Sole feature-settings editor for guest order-stop times + post-close grace. */
export function GuestOrderStopSettingsFields({
  copy,
  value,
  onChange,
  businessHours,
  businessHoursHref,
}: Props) {
  const coverage = describeGuestOrderStopCoverage({ config: value, businessHours });
  const afterCloseHours = Math.round(value.afterCloseMinutes / 60);
  const isEmpty = value.times.length === 0;

  const setTimeAt = (index: number, raw: string) => {
    const times = value.times.map((t, i) => (i === index ? raw : t));
    onChange({ ...value, times });
  };

  const removeAt = (index: number) => {
    onChange({ ...value, times: value.times.filter((_, i) => i !== index) });
  };

  const addTime = () => {
    onChange({ ...value, times: [...value.times, ''] });
  };

  return (
    <div className="space-y-4 px-4 py-4 bg-brand-bg/40">
      {coverage.hasBusinessHours ? null : (
        <p
          role="alert"
          className="rounded-lg border border-amber-500/50 bg-amber-500/10 px-3 py-2.5 text-[13px] text-brand-text"
        >
          {copy.guestOrderStopNoHours}{' '}
          <Link href={businessHoursHref} className="font-medium text-brand-gold hover:underline">
            {copy.guestOrderStopNoHoursLink}
          </Link>
        </p>
      )}
      <div>
        <span className="block text-[15px] font-medium text-brand-text">{copy.guestOrderStopTimes}</span>
        <span className="block text-[13px] text-brand-text-muted mt-0.5 mb-3">
          {copy.guestOrderStopTimesDesc}
        </span>
        {isEmpty ? (
          <p className="mb-2.5 text-[13px] text-brand-text-muted">{copy.guestOrderStopTimesEmpty}</p>
        ) : (
          <ul className="mb-2.5 space-y-2">
            {value.times.map((time, index) => {
              const normalized = normalizeHmInput(time);
              return (
                <li
                  key={`stop-time-${index}`}
                  className="flex flex-wrap items-end gap-2 rounded-xl border border-brand-border/80 bg-brand-card px-3 py-2.5"
                >
                  <TimeHmInput
                    compact
                    label={copy.guestOrderStopTimes}
                    value={time}
                    onChange={(next) => setTimeAt(index, next)}
                    aria-label={`${copy.guestOrderStopTimes} ${index + 1}`}
                  />
                  <button
                    type="button"
                    className="pb-1.5 text-[12px] font-medium text-brand-text-muted hover:text-brand-text hover:underline"
                    onClick={() => removeAt(index)}
                  >
                    {copy.guestOrderStopRemoveTime}
                  </button>
                  {time.trim() && !normalized ? (
                    <span className="w-full text-[12px] text-red-500">HH:mm</span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {coverage.unusedTimes.length ? (
          <p role="alert" className="mb-2.5 text-[12px] text-amber-600">
            {copy.guestOrderStopUnusedTimes.replace('{times}', coverage.unusedTimes.join(', '))}
          </p>
        ) : null}
        <button
          type="button"
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-brand-gold/70 px-3 py-2.5 text-sm text-brand-gold hover:bg-brand-gold/10"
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
          <ul className="mt-1.5 space-y-0.5 text-[13px] text-brand-text-muted tabular-nums">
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
        <span className="block text-[12px] text-brand-text-muted mt-0.5 mb-2">
          {copy.guestOrderStopAfterCloseDesc}
        </span>
        <div className="flex items-center gap-2">
          <IntegerInput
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
