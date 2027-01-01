import { NextResponse } from 'next/server';
import { countCheckoutRequestsQueue } from '@/lib/checkout-requests-queue';
import { getDashboardAccess } from '@/lib/dashboard-access-cached';
import type {
  DashboardQueueBadgeItem,
  DashboardQueueBadgesResponse,
} from '@/lib/dashboard-queue-badges';
import { resolveDashboardQueueGates } from '@/lib/dashboard-queue-gates';
import { ONLINE_TAKEAWAY_PENDING_STATUSES } from '@/lib/online-takeaway/online-takeaway-rules';
import {
  computePremiumLockedNavIds,
  loadRestaurantProEntitledKeys,
} from '@/lib/premium/access';
import { requireStoreRestaurantId } from '@/lib/restaurant-api-store';
import { createAdminClient } from '@/lib/supabase/admin';
import { calendarDateInTimezone, parseRestaurantTimeZone } from '@/lib/zoned-time';

export const runtime = 'nodejs';

/**
 * Lightweight dashboard queue badge endpoint:
 * - Returns `null` for disabled / unauthorized / non-Pro channels (never 403).
 * - Samples `serverNow` BEFORE starting queries so orders created mid-flight are not lost.
 * - Returns 500 on any DB error so clients retain their previous badge state.
 */
export async function GET(
  _req: Request,
  { params }: { params: { slug: string } },
) {
  const storeId = await requireStoreRestaurantId(params.slug);
  if (storeId instanceof NextResponse) return storeId;

  const access = await getDashboardAccess(storeId);
  if (access.mode === 'unauthenticated') {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }
  if (access.mode === 'forbidden') {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }
  if (access.mode === 'access_error') {
    return NextResponse.json({ error: 'fetch_failed' }, { status: 500 });
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: 'server_misconfigured' }, { status: 503 });
  }

  try {
    const entitledKeys = await loadRestaurantProEntitledKeys(access.restaurant.id);
    const premiumLockedNavIds = computePremiumLockedNavIds(access.restaurant, entitledKeys);
    const gates = resolveDashboardQueueGates(access.loaded.capabilities, premiumLockedNavIds);

    // Sample baseline timestamp BEFORE querying so mid-query inserts remain newer than baseline.
    const serverNowDate = new Date();
    const serverNow = serverNowDate.toISOString();
    const restaurantId = access.restaurant.id;
    const timeZone = parseRestaurantTimeZone(access.restaurant.timezone);
    const todayInStore = calendarDateInTimezone(serverNowDate, timeZone);

    const [checkoutPendingCount, reservationNew, onlineTakeawayPending] = await Promise.all([
      gates.checkoutEnabled
        ? countCheckoutRequestsQueue(admin, restaurantId)
        : Promise.resolve(null),
      gates.reservationsEnabled
        ? (async (): Promise<DashboardQueueBadgeItem[]> => {
            const { data, error } = await admin
              .from('reservations')
              .select('id, created_at')
              .eq('restaurant_id', restaurantId)
              .eq('status', 'new')
              .gte('reservation_date', todayInStore);
            if (error) throw new Error(error.message);
            return (data ?? []).map((row) => ({
              id: row.id as string,
              createdAt: row.created_at as string,
            }));
          })()
        : Promise.resolve(null),
      gates.onlineTakeawayEnabled
        ? (async (): Promise<DashboardQueueBadgeItem[]> => {
            const { data, error } = await admin
              .from('online_takeaway_orders')
              .select('id, created_at')
              .eq('restaurant_id', restaurantId)
              .in('status', [...ONLINE_TAKEAWAY_PENDING_STATUSES]);
            if (error) throw new Error(error.message);
            return (data ?? []).map((row) => ({
              id: row.id as string,
              createdAt: row.created_at as string,
            }));
          })()
        : Promise.resolve(null),
    ]);

    const body: DashboardQueueBadgesResponse = {
      checkoutPendingCount,
      reservationNew,
      onlineTakeawayPending,
      serverNow,
    };
    return NextResponse.json(body);
  } catch {
    return NextResponse.json({ error: 'fetch_failed' }, { status: 500 });
  }
}
