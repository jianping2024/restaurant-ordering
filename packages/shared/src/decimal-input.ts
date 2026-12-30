/**
 * Sole HTML attribute contract for decimal/price text inputs across web and ops.
 * Avoids native `<input type="number">` locale/step inconsistencies (e.g. `step="0.1"` blocking `0.55`).
 */
export const DECIMAL_INPUT_HTML_PROPS = {
  type: 'text',
  inputMode: 'decimal',
  lang: 'en',
  autoComplete: 'off',
} as const;

/** Map locale-specific decimal separators before stripping (mobile PT/EU comma, zh fullwidth). */
function unifyDecimalSeparators(raw: string): string {
  return raw.replace(/[，。．]/g, '.').replace(/,/g, '.');
}

/** Round a finite number to 2 decimal places (euro cents). */
export function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Decimal text input without leading zeros on the integer part (e.g. `"05.5"` → `"5.5"`),
 * allowing at most 2 decimal places. Empty string stays `""`.
 */
export function normalizeDecimalInput(raw: string): string {
  const cleaned = unifyDecimalSeparators(raw).replace(/[^\d.]/g, '');
  if (!cleaned) return '';
  const hasDot = cleaned.includes('.');
  const [intRaw = '', ...decimalParts] = cleaned.split('.');
  const decimalRaw = decimalParts.join('').slice(0, 2);

  let normalizedInt = intRaw || '0';
  if (normalizedInt.length > 1) {
    normalizedInt = normalizedInt.replace(/^0+/, '');
    if (!normalizedInt) normalizedInt = '0';
  }

  if (!hasDot) return normalizedInt;
  return `${normalizedInt}.${decimalRaw}`;
}

/**
 * Parse a decimal draft string into a finite number rounded to 2 decimals, or `null` when empty/invalid.
 * Clamps to `opts.min` / `opts.max` when provided.
 */
export function parseOptionalDecimal(
  raw: string,
  opts?: { min?: number; max?: number },
): number | null {
  const normalized = normalizeDecimalInput(raw);
  if (normalized === '') return null;
  const n = parseFloat(normalized);
  if (!Number.isFinite(n)) return null;
  let v = roundMoney(n);
  if (opts?.min != null) v = Math.max(opts.min, v);
  if (opts?.max != null) v = Math.min(opts.max, v);
  return v;
}

/**
 * Parse a decimal draft string into a bounded finite number (empty/invalid → `opts.min ?? 0`).
 */
export function parseDecimalInput(raw: string, opts?: { min?: number; max?: number }): number {
  return parseOptionalDecimal(raw, opts) ?? opts?.min ?? 0;
}

/** Display a number in a decimal input (no spurious leading zeros or NaN). */
export function formatDecimalInputValue(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return String(n);
}
