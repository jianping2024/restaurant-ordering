import { createHmac } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Member features owned by the platform (central Ops for store machines, the cloud apps for
 * cloud stores): the per-store customer key and the daily verification e-mail budget.
 * Server only: imported by subpath, never through the package index (that one reaches browsers).
 */

/** Rotation is per store: raise `restaurants.customer_key_version`, never the master key. */
export function deriveStoreCustomerKey(
  masterKey: string,
  restaurantId: string,
  version: number,
): string {
  return createHmac('sha256', masterKey)
    .update(`customer:v${version}:${restaurantId}`)
    .digest('hex');
}

/**
 * The store's customer key, or null when the master key is not configured or the version cannot
 * be read. Callers report "unavailable"; nobody mints a replacement.
 */
export async function loadPlatformStoreCustomerKey(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<string | null> {
  const masterKey = process.env.MESA_CUSTOMER_MASTER_KEY?.trim();
  if (!masterKey) return null;
  const { data, error } = await admin
    .from('restaurants')
    .select('customer_key_version')
    .eq('id', restaurantId)
    .maybeSingle();
  if (error || typeof data?.customer_key_version !== 'number') {
    console.error('[customer-key] version read failed:', error?.message ?? 'no row');
    return null;
  }
  return deriveStoreCustomerKey(masterKey, restaurantId, data.customer_key_version);
}

/**
 * Count one verification e-mail against today's budget of this platform database (UTC day).
 * Central and cloud keep separate databases, so each passes its own default;
 * `MESA_AUTH_EMAIL_DAILY_LIMIT` overrides it.
 */
export async function takePlatformAuthEmail(
  admin: SupabaseClient,
  defaultLimit: number,
): Promise<boolean> {
  const configured = Number(process.env.MESA_AUTH_EMAIL_DAILY_LIMIT?.trim() || Number.NaN);
  const { data, error } = await admin.rpc('take_platform_auth_email', {
    p_limit: Number.isInteger(configured) && configured > 0 ? configured : defaultLimit,
  });
  if (error) {
    console.error('[auth-email] budget check failed:', error.message);
    return false;
  }
  return data === true;
}
