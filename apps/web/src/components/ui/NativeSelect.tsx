'use client';

import type { SelectHTMLAttributes } from 'react';
import { FORM_CONTROL_TEXT_CLASS } from '@/lib/form-control-text';

/**
 * Sole native `<select>` shell: `appearance-none` face + absolute SVG chevron.
 * Callers pass face classes (must include right padding for the chevron).
 * Do not paint a second OS disclosure triangle beside this shell.
 */
export function NativeSelectChevron({
  size = 12,
  className = 'right-1.5 opacity-70',
}: {
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={`pointer-events-none absolute inset-y-0 flex items-center text-brand-text-muted ${className}`}
      aria-hidden
    >
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none">
        <path
          d="M4 6l4 4 4-4"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </span>
  );
}

/** Dashboard list filter-bar compact select face (abnormal ops, operation logs). */
export const DASHBOARD_COMPACT_SELECT_CLASS =
  `rounded-md border border-brand-border bg-brand-bg pl-2 pr-6 py-1 ${FORM_CONTROL_TEXT_CLASS} text-brand-text focus:outline-none focus:border-brand-gold/40`;

/** Standard dashboard/staff form select face (full-width, 16px iOS-safe, 44px touch-friendly). */
export const DASHBOARD_FIELD_SELECT_CLASS =
  `w-full rounded-lg border border-brand-border bg-brand-card pl-3.5 pr-9 py-2.5 ${FORM_CONTROL_TEXT_CLASS} text-brand-text focus:outline-none focus:ring-2 focus:ring-brand-gold/40 disabled:opacity-50`;

type NativeSelectVariant = 'field' | 'compact';

const NATIVE_SELECT_VARIANT_PRESETS: Record<
  NativeSelectVariant,
  { face: string; wrapper: string; chevronSize: number; chevronClass: string }
> = {
  field: {
    face: DASHBOARD_FIELD_SELECT_CLASS,
    wrapper: 'w-full',
    chevronSize: 14,
    chevronClass: 'right-2.5 opacity-70',
  },
  compact: {
    face: DASHBOARD_COMPACT_SELECT_CLASS,
    wrapper: '',
    chevronSize: 12,
    chevronClass: 'right-1.5 opacity-70',
  },
};

type NativeSelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  variant?: NativeSelectVariant;
  wrapperClassName?: string;
  chevronSize?: number;
  chevronClassName?: string;
};

export function NativeSelect({
  variant,
  className = '',
  wrapperClassName,
  chevronSize,
  chevronClassName,
  children,
  ...props
}: NativeSelectProps) {
  const preset = variant ? NATIVE_SELECT_VARIANT_PRESETS[variant] : !className ? NATIVE_SELECT_VARIANT_PRESETS.field : null;
  const mergedClassName = ['appearance-none [-webkit-appearance:none] cursor-pointer', preset?.face, className]
    .filter(Boolean)
    .join(' ');
  const resolvedWrapperClassName = wrapperClassName ?? preset?.wrapper ?? '';
  const resolvedChevronSize = chevronSize ?? preset?.chevronSize ?? 12;
  const resolvedChevronClassName = chevronClassName ?? preset?.chevronClass ?? 'right-1.5 opacity-70';

  return (
    <span className={`relative inline-flex shrink-0 ${resolvedWrapperClassName}`.trim()}>
      <select className={mergedClassName} {...props}>
        {children}
      </select>
      <NativeSelectChevron size={resolvedChevronSize} className={resolvedChevronClassName} />
    </span>
  );
}
