/**
 * Sole short-link contract for table QR codes (`/T/{SHORT_CODE}`).
 * Uppercase path + code lets QR encoders stay in Alphanumeric Mode (5.5 bits/char -> 25x25 V2).
 * Format matches DB CHECK `restaurant_tables_short_code_format` (Crockford Base32, 6..12 chars).
 */

export const TABLE_QR_SHORT_PATH_PREFIX = '/T';

const TABLE_SHORT_CODE_RE = /^[0-9a-hjkmnp-tv-z]{6,12}$/;

export function parseTableShortCodeParam(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toLowerCase();
  return TABLE_SHORT_CODE_RE.test(normalized) ? normalized : null;
}

export function buildTableMenuRedirectPath(slug: string, tableId: string): string {
  return `/${encodeURIComponent(slug)}/menu?table_id=${encodeURIComponent(tableId)}`;
}
