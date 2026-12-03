'use client';

import { IntegerInput } from '@/components/ui/IntegerInput';
import { TimeHmInput } from '@/components/ui/TimeHmInput';
import { FEATURES_INTEGER_INPUT } from '@/components/dashboard/feature-settings-control-chrome';
import {
  GUEST_ORDER_STOP_AFTER_CLOSE_MINUTES_MAX,
  GUEST_ORDER_STOP_AFTER_CLOSE_MINUTES_MIN,
  type GuestOrderStopConfig,
} from '@/lib/guest-order-stop';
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
};

type Props = {
  copy: Copy;
  value: GuestOrderStopConfig;
  onChange: (next: GuestOrderStopConfig) => void;
};

/** Sole feature-settings editor for guest order-stop times + post-close grace. */
export function GuestOrderStopSettingsFields({ copy, value, onChange }: Props) {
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
        <button
          type="button"
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-brand-gold/70 px-3 py-2.5 text-sm text-brand-gold hover:bg-brand-gold/10"
          onClick={addTime}
        >
          <span aria-hidden>+</span>
          {copy.guestOrderStopAddTime}
        </button>
      </div>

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
