/**
 * Sole form-control styling tokens for `apps/ops` (semantic ops-* theme tokens).
 */
export const OPS_FIELD_CLASS =
  'mt-1 w-full rounded-lg border border-ops-border-strong bg-ops-bg px-3 py-2 text-sm text-ops-text placeholder:text-ops-subtle transition-colors hover:border-ops-border-hover focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30 disabled:cursor-not-allowed disabled:opacity-50';

export const OPS_FIELD_INLINE_CLASS =
  'rounded-lg border border-ops-border-strong bg-ops-bg px-3 py-2 text-sm text-ops-text placeholder:text-ops-subtle transition-colors hover:border-ops-border-hover focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30 disabled:cursor-not-allowed disabled:opacity-50';

export const OPS_CHECKBOX_CLASS =
  'h-4 w-4 shrink-0 rounded border border-ops-border-hover bg-ops-bg accent-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40 disabled:cursor-not-allowed disabled:opacity-50';

export function opsRadioCardClass(active: boolean, disabled = false): string {
  return [
    'inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors select-none',
    disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
    active
      ? 'border-ops-accent-border/70 bg-ops-accent-bg text-ops-text'
      : 'border-ops-border-strong bg-ops-bg/60 text-ops-text-secondary hover:border-ops-border-hover',
  ].join(' ');
}

export function opsRadioDotClass(active: boolean): string {
  return [
    'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors',
    active ? 'border-ops-accent-border bg-ops-accent-bg' : 'border-ops-border-hover bg-ops-bg',
  ].join(' ');
}
