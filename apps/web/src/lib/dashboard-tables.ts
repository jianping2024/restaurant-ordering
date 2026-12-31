import type { AuthorizedRestaurantId } from '@/lib/permissions/authorized-restaurant-id';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getDashboardOperationalContext } from '@/lib/dashboard-access-cached';
import { loadRestaurantTableGroups } from '@/lib/dashboard-table-groups-server';
import {
  type RestaurantTableGroup,
  type RestaurantTableGroupMember,
} from '@/lib/restaurant-table-groups';
import {
  sortRestaurantTables,
  type RestaurantTable,
  type RestaurantTableQrRow,
} from '@/lib/restaurant-tables';

export type DashboardTables =
  | {
      admin: SupabaseClient;
      /** Auth-gate store id — the only id service-role writes may use. */
      restaurantId: AuthorizedRestaurantId;
      restaurant: {
        id: string;
        name: string;
        slug: string;
        owner_id: string;
        print_locale: 'zh' | 'en' | 'pt' | null;
        feature_flags?: Record<string, unknown> | null;
      };
      tables: RestaurantTableQrRow[];
      groups: RestaurantTableGroup[];
      members: RestaurantTableGroupMember[];
      occupiedTableIds: string[];
    }
  | { error: string; status: number; message?: string };

async function loadOccupiedTableIds(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<string[]> {
  const { data, error } = await admin
    .from('table_sessions')
    .select('table_id')
    .eq('restaurant_id', restaurantId)
    .in('status', ['open', 'billing']);

  if (error) return [];
  return (data || []).map((row) => row.table_id as string);
}

/** Sole reader for live (non-deleted) restaurant tables in dashboard QR/settings shape. */
export async function reloadDashboardTableRows(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<{ tables: RestaurantTableQrRow[] } | { error: string; status: number; message?: string }> {
  const { data, error } = await admin
    .from('restaurant_tables')
    .select('id, restaurant_id, display_name, short_code, sort_order, seat_min, seat_max, deleted_at, created_at')
    .eq('restaurant_id', restaurantId)
    .is('deleted_at', null);

  if (error) {
    return { error: 'tables_query_failed', status: 500, message: error.message };
  }

  const tables: RestaurantTableQrRow[] = sortRestaurantTables((data || []) as RestaurantTable[]).map(
    ({ id, display_name, short_code, sort_order, seat_min, seat_max }) => ({
      id,
      display_name,
      short_code,
      sort_order,
      seat_min,
      seat_max,
    }),
  );
  return { tables };
}

export async function loadDashboardTables(restaurantId: string): Promise<DashboardTables> {
  const ctx = await getDashboardOperationalContext('dashboard.tables.view', restaurantId);
  if ('error' in ctx) {
    return { error: ctx.error, status: ctx.status };
  }

  const [restaurantResult, tablesResult, groupData, occupiedTableIds] = await Promise.all([
    ctx.admin
      .from('restaurants')
      .select('id, name, slug, owner_id, print_locale, feature_flags')
      .eq('id', ctx.restaurantId)
      .maybeSingle(),
    reloadDashboardTableRows(ctx.admin, ctx.restaurantId),
    loadRestaurantTableGroups(ctx.admin, ctx.restaurantId),
    loadOccupiedTableIds(ctx.admin, ctx.restaurantId),
  ]);

  const { data: restaurant, error: restaurantError } = restaurantResult;
  if (restaurantError || !restaurant) {
    return { error: 'restaurant_not_found', status: 404, message: restaurantError?.message };
  }

  if ('error' in tablesResult) {
    return tablesResult;
  }

  if ('error' in groupData) {
    return {
      error: groupData.error,
      status: groupData.status,
      message: groupData.message,
    };
  }

  return {
    admin: ctx.admin,
    restaurantId: ctx.restaurantId,
    restaurant: restaurant as {
      id: string;
      name: string;
      slug: string;
      owner_id: string;
      print_locale: 'zh' | 'en' | 'pt' | null;
      feature_flags?: Record<string, unknown> | null;
    },
    tables: tablesResult.tables,
    groups: groupData.groups,
    members: groupData.members,
    occupiedTableIds,
  };
}
