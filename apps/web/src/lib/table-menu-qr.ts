import { getPublicWebOrigin } from '@/lib/site-origin';
import type { RestaurantTableQrRow } from '@/lib/restaurant-tables';
import { TABLE_QR_SHORT_PATH_PREFIX } from '@/lib/table-short-code';

export const TABLE_QR_ERROR_CORRECTION_LEVEL = 'M' as const;

const TABLE_QR_OPTIONS = {
  width: 200,
  margin: 2,
  errorCorrectionLevel: TABLE_QR_ERROR_CORRECTION_LEVEL,
  color: { dark: '#0f0e0c', light: '#f5f0e8' },
} as const;

const STAFF_LOGIN_QR_OPTIONS = {
  width: 220,
  margin: 2,
  color: { dark: '#0f0e0c', light: '#f5f0e8' },
} as const;

export type TableQrTarget = Pick<RestaurantTableQrRow, 'id' | 'short_code'>;

const tableQrCache = new Map<string, string>();
let staffLoginQrCache: { key: string; dataUrl: string } | null = null;

function resolveOrigin(origin?: string): string {
  return origin?.replace(/\/$/, '') || getPublicWebOrigin();
}

/**
 * Sole URL encoded into table QR codes and table preview links (`HTTPS://HOST/T/{SHORT_CODE}`).
 * Uppercase keeps the payload in QR Alphanumeric Mode (25×25 V2 at M-level 15% ECC).
 */
export function buildTableMenuQrUrl(shortCode: string, origin?: string): string {
  return `${resolveOrigin(origin).toUpperCase()}${TABLE_QR_SHORT_PATH_PREFIX}/${encodeURIComponent(shortCode.toUpperCase())}`;
}

export function buildStaffLoginQrUrl(slug: string, origin?: string): string {
  return `${resolveOrigin(origin)}/${slug}/staff/login`;
}

export function tableQrDownloadFilename(displayName: string): string {
  const safe = displayName.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'table';
  return `table-${safe}-qr.svg`;
}

function tableQrCacheKey(target: TableQrTarget, origin: string): string {
  return `${origin}|${target.short_code}|${target.id}`;
}

async function loadQrEncoder() {
  const { default: QRCode } = await import('qrcode');
  return QRCode;
}

export async function generateTableQrDataUrl(
  target: TableQrTarget,
  origin?: string,
): Promise<string> {
  const base = resolveOrigin(origin);
  const key = tableQrCacheKey(target, base);
  const cached = tableQrCache.get(key);
  if (cached) return cached;

  const QRCode = await loadQrEncoder();
  const dataUrl = await QRCode.toDataURL(
    buildTableMenuQrUrl(target.short_code, base),
    TABLE_QR_OPTIONS,
  );
  tableQrCache.set(key, dataUrl);
  return dataUrl;
}

export function removeTableQrCache(tableId: string): void {
  const suffix = `|${tableId}`;
  for (const key of Array.from(tableQrCache.keys())) {
    if (key.endsWith(suffix)) tableQrCache.delete(key);
  }
}

export async function ensureTableQrCodes(
  targets: readonly TableQrTarget[],
  origin?: string,
): Promise<Record<string, string>> {
  const entries = await Promise.all(
    targets.map(
      async (target) => [target.id, await generateTableQrDataUrl(target, origin)] as const,
    ),
  );
  return Object.fromEntries(entries);
}

export async function generateStaffLoginQrDataUrl(slug: string, origin?: string): Promise<string> {
  const base = resolveOrigin(origin);
  const key = `${base}|${slug}`;
  if (staffLoginQrCache?.key === key) return staffLoginQrCache.dataUrl;

  const QRCode = await loadQrEncoder();
  const dataUrl = await QRCode.toDataURL(buildStaffLoginQrUrl(slug, base), STAFF_LOGIN_QR_OPTIONS);
  staffLoginQrCache = { key, dataUrl };
  return dataUrl;
}

/** Membership card: dark on white so a scanner reads it from any phone theme. */
export async function generateMemberCardQrDataUrl(passToken: string): Promise<string> {
  const QRCode = await loadQrEncoder();
  return QRCode.toDataURL(passToken, { width: 480, margin: 2, errorCorrectionLevel: 'M' });
}
