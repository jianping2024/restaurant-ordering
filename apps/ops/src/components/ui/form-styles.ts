/**
 * Sole form-control styling tokens for `apps/ops` (dark zinc + amber brand focus).
 */
export const OPS_FIELD_CLASS =
  'mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors hover:border-zinc-500 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30 disabled:cursor-not-allowed disabled:opacity-50';

export const OPS_FIELD_INLINE_CLASS =
  'rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 transition-colors hover:border-zinc-500 focus:border-amber-500 focus:outline-none focus:ring-2 focus:ring-amber-500/30 disabled:cursor-not-allowed disabled:opacity-50';

export const OPS_CHECKBOX_CLASS =
  'h-4 w-4 shrink-0 rounded border border-zinc-600 bg-zinc-950 accent-amber-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/40 disabled:cursor-not-allowed disabled:opacity-50';

export function opsRadioCardClass(active: boolean, disabled = false): string {
  return [
    'inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm transition-colors select-none',
    disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
    active
      ? 'border-amber-500/70 bg-amber-500/10 text-zinc-100'
      : 'border-zinc-700 bg-zinc-950/60 text-zinc-300 hover:border-zinc-500',
  ].join(' ');
}

export function opsRadioDotClass(active: boolean): string {
  return [
    'inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors',
    active ? 'border-amber-500 bg-amber-500/20' : 'border-zinc-600 bg-zinc-950',
  ].join(' ');
}
