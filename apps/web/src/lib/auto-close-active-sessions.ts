import type { SupabaseClient } from '@supabase/supabase-js';
import { getZonedCalendarParts, parseRestaurantTimeZone } from '@/lib/zoned-time';
import { closeActiveTableSessionWithOperationalCleanup } from '@/lib/close-active-table-session-with-cleanup';

/** Nightly auto-close: 05:00 in each restaurant's own zone (`restaurants.timezone`). */
export const NIGHTLY_AUTO_CLOSE_HOUR = 5;

export function isNightlyAutoCloseDue(timeZone: string, now = new Date()): boolean {
  return getZonedCalendarParts(now, timeZone).hour === NIGHTLY_AUTO_CLOSE_HOUR;
}

/**
 * Who decides "run now": `due` = per-restaurant local-hour gate (cloud cron);
 * `always` = caller already scheduled (on-prem daily-cutover).
 */
export type NightlyAutoClosePolicy = 'due' | 'always';

/** Restaurants whose nightly close runs now (`always` → every restaurant). */
export async function listNightlyAutoCloseRestaurantIds(
  admin: SupabaseClient,
  policy: NightlyAutoClosePolicy,
  now = new Date(),
): Promise<string[]> {
  const { data, error } = await admin.from('restaurants').select('id, timezone');
  if (error) throw error;
  return (data || [])
    .filter(
      (row) =>
        policy === 'always' ||
        isNightlyAutoCloseDue(parseRestaurantTimeZone(row.timezone), now),
    )
    .map((row) => row.id as string);
}

/**
 * Nightly cutover: same operational close as waiter/owner (cancel unpaid splits, void lines, close session).
 * Does NOT use manual close RPC — intentionally bypasses checkout confirm (05:00 local).
 * Processes each open/billing table row of the given restaurants once.
 */
export async function closeOpenBillingSessions(
  admin: SupabaseClient,
  restaurantIds: readonly string[],
): Promise<{ closedCount: number }> {
  if (restaurantIds.length === 0) return { closedCount: 0 };
  const { data: rows, error } = await admin
    .from('table_sessions')
    .select('restaurant_id, table_id')
    .in('restaurant_id', [...restaurantIds])
    .in('status', ['open', 'billing']);

  if (error) throw error;
  let closedCount = 0;
  for (const row of rows || []) {
    const rid = row.restaurant_id as string;
    const tid = row.table_id as string;
    const result = await closeActiveTableSessionWithOperationalCleanup(admin, rid, tid, 'auto_nightly');
    if (result.ok) closedCount += 1;
  }
  return { closedCount };
}
