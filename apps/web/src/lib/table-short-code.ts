/**
 * Sole short-link contract for table QR codes (`/t/{short_code}`).
 * Format matches DB CHECK `restaurant_tables_short_code_format` (Crockford Base32, 6..12 chars).
 */

export const TABLE_QR_SHORT_PATH_PREFIX = '/t';

const TABLE_SHORT_CODE_RE = /^[0-9a-hjkmnp-tv-z]{6,12}$/;

export function parseTableShortCodeParam(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toLowerCase();
  return TABLE_SHORT_CODE_RE.test(normalized) ? normalized : null;
}

export function buildTableMenuRedirectPath(slug: string, tableId: string): string {
  return `/${encodeURIComponent(slug)}/menu?table_id=${encodeURIComponent(tableId)}`;
}
