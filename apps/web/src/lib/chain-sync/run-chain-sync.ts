import 'server-only';

import type { ChainSyncRequest, ChainSyncState } from '@mesa/shared';
import { loadChainSyncDay } from '@/lib/chain-sync/load-chain-sync-day';
import { pendingChainSyncDays, type BusinessDayChange } from '@/lib/chain-sync/pending-days';
import type { PlatformLicenseConfig } from '@/lib/license-platform-config';
import type { createAdminClient } from '@/lib/supabase/admin';
import { calendarDateInTimezone, RESTAURANT_TIMEZONE_DEFAULT } from '@/lib/zoned-time';

/** Stop starting new days after this long; the caller repeats until `upToDate`. */
const RUN_BUDGET_MS = 40_000;
const REQUEST_TIMEOUT_MS = 30_000;

type ChainSyncRunResult = { upToDate: boolean; sentDays: string[]; pendingDays: number };

async function callCentral(
  config: PlatformLicenseConfig,
  body?: ChainSyncRequest,
): Promise<unknown> {
  const res = await fetch(`${config.platformUrl}/api/platform/chain/sync`, {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${config.checkinCredential}`,
      'Content-Type': 'application/json',
      'User-Agent': 'MesaChainSync/2.0',
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) {
    throw new Error(`central ${res.status}: ${json?.error ?? 'no_body'} ${json?.detail ?? ''}`.trim());
  }
  return json;
}

/** Send central every business day it lacks or holds from before the store's last change. */
export async function runChainSync(
  admin: ReturnType<typeof createAdminClient>,
  config: PlatformLicenseConfig,
): Promise<ChainSyncRunResult> {
  const deadline = Date.now() + RUN_BUDGET_MS;
  const state = (await callCentral(config)) as ChainSyncState;

  // The credential decides which store this is, never "the first store" in the local database.
  const { data: restaurant, error: restaurantError } = await admin
    .from('restaurants')
    .select('id, timezone')
    .eq('id', state.restaurantId)
    .maybeSingle();
  if (restaurantError) throw new Error(restaurantError.message);
  if (!restaurant) throw new Error('restaurant_not_in_local_database');

  const timeZone = restaurant.timezone || RESTAURANT_TIMEZONE_DEFAULT;
  const { data: changes, error: changesError } = await admin.rpc('chain_business_day_changes', {
    p_restaurant_id: restaurant.id,
    p_timezone: timeZone,
  });
  if (changesError) throw new Error(changesError.message);

  const pending = pendingChainSyncDays(changes as BusinessDayChange[], state.days);
  if (pending.length === 0) {
    await callCentral(config, { day: null, upToDate: true });
    return { upToDate: true, sentDays: [], pendingDays: 0 };
  }

  const today = calendarDateInTimezone(new Date(), timeZone);
  const sentDays: string[] = [];
  const failures: string[] = [];
  for (const businessDate of pending) {
    if (Date.now() > deadline) break;
    try {
      const day = await loadChainSyncDay(admin, restaurant.id, businessDate, timeZone, today);
      await callCentral(config, { day, upToDate: sentDays.length + 1 === pending.length });
      sentDays.push(businessDate);
    } catch (err) {
      // One bad day must not hold back the others; it stays pending and the run still fails.
      failures.push(`${businessDate}: ${err instanceof Error ? err.message : 'unknown'}`);
    }
  }
  if (failures.length > 0) {
    throw new Error(`${failures.length} day(s) failed, ${sentDays.length} sent. ${failures[0]}`);
  }
  const pendingDays = pending.length - sentDays.length;
  return { upToDate: pendingDays === 0, sentDays, pendingDays };
}
