'use client';

import { useId } from 'react';
import { IntegerInput } from '@/components/ui/IntegerInput';

type NumberStepperProps = {
  label?: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  decrementLabel?: string;
  incrementLabel?: string;
  className?: string;
};

/**
 * Shared `− [value] +` stepper built on `IntegerInput`.
 * Matches `FORM_CONTROL_SURFACE_CLASS` height (`46px`), radius, and theme tokens.
 */
export function NumberStepper({
  label,
  value,
  onChange,
  min = 1,
  max = 99,
  decrementLabel = 'Decrease',
  incrementLabel = 'Increase',
  className = '',
}: NumberStepperProps) {
  const inputId = useId();
  const canDec = value > min;
  const canInc = value < max;

  return (
    <div className={`flex flex-col gap-1.5 ${className}`}>
      {label ? (
        <label htmlFor={inputId} className="text-sm font-medium text-brand-text-muted">
          {label}
        </label>
      ) : null}
      <div className="flex h-[46px] items-center rounded-lg border border-brand-border bg-brand-card focus-within:ring-2 focus-within:ring-brand-gold/50">
        <button
          type="button"
          disabled={!canDec}
          aria-label={decrementLabel}
          onClick={() => onChange(Math.max(min, value - 1))}
          className="flex h-full w-10 shrink-0 items-center justify-center rounded-l-lg text-lg leading-none text-brand-text-muted transition hover:bg-brand-bg/70 hover:text-brand-text disabled:cursor-not-allowed disabled:opacity-35"
        >
          −
        </button>
        <IntegerInput
          id={inputId}
          min={min}
          max={max}
          value={value}
          onChange={onChange}
          className="h-full w-full min-w-0 bg-transparent text-center font-medium text-brand-text tabular-nums focus:outline-none"
        />
        <button
          type="button"
          disabled={!canInc}
          aria-label={incrementLabel}
          onClick={() => onChange(Math.min(max, value + 1))}
          className="flex h-full w-10 shrink-0 items-center justify-center rounded-r-lg text-lg leading-none text-brand-text-muted transition hover:bg-brand-bg/70 hover:text-brand-text disabled:cursor-not-allowed disabled:opacity-35"
        >
          +
        </button>
      </div>
    </div>
  );
}
