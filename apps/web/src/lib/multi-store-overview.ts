import 'server-only';

import { isRestaurantSuspended, restaurantCityFromAddress } from '@mesa/shared';
import { loadTodayKpisForRestaurants } from '@/lib/dashboard-overview';
import type { AuthorizedRestaurantId } from '@/lib/permissions/authorized-restaurant-id';
import {
  listAuthorizedRestaurantIdsWithPermission,
  listAuthorizedRestaurantsForUser,
} from '@/lib/permissions/restaurant-access';
import { createAdminClient } from '@/lib/supabase/admin';
import { readMultiStoreKpiCache, type MultiStoreKpiSnapshot } from '@/lib/multi-store-overview-cache';
import type { MultiStoreOverview, MultiStoreOverviewRow } from '@/lib/multi-store-overview-types';
import {
  calendarDateInTimezone,
  parseRestaurantTimeZone,
  RESTAURANT_TIMEZONE_DEFAULT,
  type RestaurantTimeZone,
} from '@/lib/zoned-time';

/**
 * Sole multi-store overview loader (plan §8.4), shared by the page's server render and
 * `GET /api/multi-store/overview`. Authorization runs on every call (never cached); only the
 * KPI computation for the authorized id set is cached ~30 s.
 *
 * Rows: every store where the account holds `dashboard.overview.view` (KPIs from the same
 * {@link loadTodayKpisForRestaurants} as the single-store home), plus the account's suspended
 * stores that staff may not read (flagged, `kpis: null`). `restaurantIds` narrows to a subset;
 * ids outside the account's set are ignored.
 */
export async function loadMultiStoreOverview(
  userId: string,
  options?: { restaurantIds?: readonly string[]; now?: Date },
): Promise<MultiStoreOverview> {
  const now = options?.now ?? new Date();
  const [authorizedIds, listed] = await Promise.all([
    listAuthorizedRestaurantIdsWithPermission(userId, 'dashboard.overview.view'),
    listAuthorizedRestaurantsForUser(userId),
  ]);

  const wanted = options?.restaurantIds ? new Set(options.restaurantIds) : null;
  const inScope = (id: string) => !wanted || wanted.has(id);
  const kpiIds = authorizedIds.filter(inScope);
  const authorizedSet = new Set<string>(authorizedIds);
  const suspendedOnlyIds = listed
    .filter((r) => isRestaurantSuspended(r.suspended_at) && !authorizedSet.has(r.id) && inScope(r.id))
    .map((r) => r.id);
  const rowIds = [...kpiIds, ...suspendedOnlyIds];
  if (rowIds.length === 0) {
    return headerDay(RESTAURANT_TIMEZONE_DEFAULT, now, now.toISOString(), []);
  }

  const admin = createAdminClient();
  const storesResult = await admin
    .from('restaurants')
    .select('id, slug, name, address, suspended_at, timezone')
    .in('id', rowIds);
  if (storesResult.error) throw new Error(storesResult.error.message);

  const storeById = new Map(
    (storesResult.data || []).map((row) => [row.id as string, row as StoreRow]),
  );
  const zoneOf = (id: string) => parseRestaurantTimeZone(storeById.get(id)?.timezone);
  const snapshot = await loadKpiSnapshot(kpiIds, kpiIds.map(zoneOf), now);
  const rows: MultiStoreOverviewRow[] = [];
  for (const id of rowIds) {
    const store = storeById.get(id);
    if (!store) continue;
    rows.push({
      restaurantId: id,
      slug: store.slug,
      name: store.name ?? store.slug,
      city: restaurantCityFromAddress(store.address),
      suspended: isRestaurantSuspended(store.suspended_at),
      kpis: snapshot.kpisByRestaurantId[id] ?? null,
    });
  }
  // Header date: the first listed store's local day (stores may sit in different zones).
  return headerDay(zoneOf(rowIds[0]!), now, snapshot.generatedAt, rows);
}

function headerDay(
  timeZone: RestaurantTimeZone,
  now: Date,
  generatedAt: string,
  rows: MultiStoreOverviewRow[],
): MultiStoreOverview {
  return { todayDateKey: calendarDateInTimezone(now, timeZone), timeZone, generatedAt, rows };
}

type StoreRow = {
  id: string;
  slug: string;
  name: string | null;
  address: string | null;
  suspended_at: string | null;
  timezone: unknown;
};

function loadKpiSnapshot(
  ids: readonly AuthorizedRestaurantId[],
  zones: readonly RestaurantTimeZone[],
  now: Date,
): Promise<MultiStoreKpiSnapshot> {
  // Each store's own local day; the cache turns over when any store's day does.
  const dayKey = Array.from(new Set(zones.map((zone) => `${zone}:${calendarDateInTimezone(now, zone)}`)))
    .sort()
    .join(',');
  return readMultiStoreKpiCache(ids, dayKey, now.getTime(), async () => {
    const kpisByRestaurantId = await loadTodayKpisForRestaurants(createAdminClient(), ids, now);
    return {
      generatedAt: now.toISOString(),
      kpisByRestaurantId: Object.fromEntries(kpisByRestaurantId),
    };
  });
}
