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
    <div className="space-y-5 px-4 py-4 bg-brand-bg/40">
      <div>
        <span className="block text-[15px] font-medium text-brand-text">{copy.guestOrderStopTimes}</span>
        <span className="block text-[13px] text-brand-text-muted mt-0.5 mb-3">
          {copy.guestOrderStopTimesDesc}
        </span>
        <ul className="space-y-2">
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
        <button
          type="button"
          className="mt-2.5 inline-flex items-center gap-1 text-[13px] font-medium text-brand-gold hover:underline"
          onClick={addTime}
        >
          <span aria-hidden className="text-base leading-none">
            +
          </span>
          {copy.guestOrderStopAddTime}
        </button>
      </div>

      <label className="block">
        <span className="block text-[15px] font-medium text-brand-text">
          {copy.guestOrderStopAfterClose}
        </span>
        <span className="block text-[13px] text-brand-text-muted mt-0.5 mb-3">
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
