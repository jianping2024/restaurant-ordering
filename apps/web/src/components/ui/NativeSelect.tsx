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
  `rounded-md border border-brand-border bg-brand-bg pl-2 pr-6 py-1 ${FORM_CONTROL_TEXT_CLASS} text-brand-text appearance-none cursor-pointer focus:outline-none focus:border-brand-gold/40`;

type NativeSelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  wrapperClassName?: string;
  chevronSize?: number;
  chevronClassName?: string;
};

export function NativeSelect({
  className = '',
  wrapperClassName = '',
  chevronSize = 12,
  chevronClassName = 'right-1.5 opacity-70',
  children,
  ...props
}: NativeSelectProps) {
  return (
    <span className={`relative inline-flex shrink-0 ${wrapperClassName}`.trim()}>
      <select className={className} {...props}>
        {children}
      </select>
      <NativeSelectChevron size={chevronSize} className={chevronClassName} />
    </span>
  );
}
