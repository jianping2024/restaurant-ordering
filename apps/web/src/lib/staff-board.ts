import { cache } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Order, Buffet } from '@/types';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  sortTableGroups,
  type RestaurantTableGroup,
  type RestaurantTableGroupMember,
} from '@/lib/restaurant-table-groups';
import { compareRestaurantTables, sortRestaurantTables, type RestaurantTableRow } from '@/lib/restaurant-tables';
import { fetchCheckoutRequestedBoard } from '@/lib/table-checkout-pending';
import type { WaiterTableSessionMeta } from '@/lib/waiter-board-session';
import {
  chunkForPostgrestIn,
  loadOrdersForActiveKitchenBoard,
  loadOrdersForActiveWaiterBoardSessions,
} from '@/lib/waiter-board-active-orders';
import {
  buildActiveSessionMetaByTableId,
  type WaiterTableSessionRow,
} from '@/lib/waiter-table-session-meta';
import {
  filterWaiterTableActionTargets,
} from '@/lib/waiter-table-occupancy';
import {
  buildWaiterBoardTableSummaries,
  stubFloorTablesForLiveOccupancy,
  type WaiterBoardTableSummary,
} from '@/lib/waiter-board-snapshot';
import {
  loadWaiterTablePageModel,
  resolveOpenTableBuffetPrices,
} from '@/lib/waiter-table-detail-load';
import type { WaiterBoardOpenTableDefaults } from '@/lib/waiter-board-open-table';
import { loadTablePartyGroups } from '@/lib/table-party-groups-server';
import {
  tablePartyMemberTableIds,
  type TablePartyGroup,
  type TablePartyGroupMember,
} from '@/lib/table-party-groups';
import type { WaiterBoardLivePatch } from '@/lib/waiter-board-live';
import { attachBoardSessionRelations } from '@/lib/waiter-board-session-relation';
import { enrichKitchenOrdersWithStations } from '@/lib/kitchen-order-station-enrich';
import {
  collectKitchenBoardMenuItemIds,
  kitchenBoardMenuCatalogFromRows,
  KITCHEN_BOARD_MENU_CATALOG_SELECT,
  type KitchenBoardMenuCatalogById,
  type KitchenBoardMenuCatalogDbRow,
} from '@/lib/kitchen-board-menu-catalog';
import { kitchenReadyAfterMinutesFromConfig } from '@/lib/print-agent-config';
import { loadUpcomingWaiterReservationHints } from '@/lib/reservations/reservations-server';
import type { WaiterTableReservationHint } from '@/lib/reservations/reservation-table-assignment';

export { enrichKitchenOrdersWithStations } from '@/lib/kitchen-order-station-enrich';
export type { KitchenBoardMenuCatalogById } from '@/lib/kitchen-board-menu-catalog';

export type { WaiterTableDetailData } from '@/lib/waiter-table-detail-types';
export type { WaiterTablePageModel } from '@/lib/waiter-table-detail-types';
export type { WaiterBoardOpenTableDefaults } from '@/lib/waiter-board-open-table';
export type { WaiterBoardLivePatch } from '@/lib/waiter-board-live';

export type WaiterBoardData = {
  sessionMetaByTableId: Record<string, WaiterTableSessionMeta>;
  checkoutRequestedTableIds: string[];
  checkoutRequestedAtByTableId: Record<string, string>;
  tables: RestaurantTableRow[];
  groups: RestaurantTableGroup[];
  members: RestaurantTableGroupMember[];
  /** Runtime「同行组」— board marker; blocks self transfer/merge; excluded from merge targets. */
  parties: TablePartyGroup[];
  partyMembers: TablePartyGroupMember[];
  tableSummaries: WaiterBoardTableSummary[];
  restaurantHasActiveBuffets: boolean;
  /** Restaurant-level seed for idle-table open sheet — avoids per-click full page fetch for display. */
  openTableDefaults: WaiterBoardOpenTableDefaults | null;
  /** Sanitized read-only upcoming confirmed booking hint per table (no guest PII). */
  upcomingReservationByTableId?: Record<string, WaiterTableReservationHint>;
};

type WaiterBoardOccupancyCore = {
  sessionRows: WaiterTableSessionRow[];
  orders: Order[];
  sessionMetaByTableId: Record<string, WaiterTableSessionMeta>;
  checkoutRequestedTableIds: string[];
  checkoutRequestedAtByTableId: Record<string, string>;
  parties: TablePartyGroup[];
  partyMembers: TablePartyGroupMember[];
};

/** Shared occupancy reads for full + live (sessions, checkout, parties, orders). */
async function loadWaiterBoardOccupancyCore(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<WaiterBoardOccupancyCore> {
  const [{ data: sessions }, checkoutRequested, partyLoaded] = await Promise.all([
    admin
      .from('table_sessions')
      .select('id, table_id, opened_at, status, opened_by_user_id, opened_by_name, ordering_channel')
      .eq('restaurant_id', restaurantId)
      .in('status', ['open', 'billing']),
    fetchCheckoutRequestedBoard(admin, restaurantId),
    loadTablePartyGroups(admin, restaurantId),
  ]);

  const sessionRows = (sessions || []) as WaiterTableSessionRow[];
  const orders = await loadOrdersForActiveWaiterBoardSessions(admin, restaurantId, sessionRows);
  let sessionMetaByTableId = buildActiveSessionMetaByTableId(sessionRows);
  sessionMetaByTableId = await attachBoardSessionRelations(
    admin,
    restaurantId,
    sessionMetaByTableId,
  );

  return {
    sessionRows,
    orders,
    sessionMetaByTableId,
    checkoutRequestedTableIds: checkoutRequested.tableIds,
    checkoutRequestedAtByTableId: checkoutRequested.atByTableId,
    parties: partyLoaded.parties,
    partyMembers: partyLoaded.partyMembers,
  };
}

/** Doorbell / live — no floor tables query; opener from stamped opened_by_name. */
export async function fetchWaiterBoardLive(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<WaiterBoardLivePatch> {
  const [occupancy, upcomingReservationByTableId] = await Promise.all([
    loadWaiterBoardOccupancyCore(admin, restaurantId),
    loadUpcomingWaiterReservationHints(admin, restaurantId),
  ]);
  const stubTables = stubFloorTablesForLiveOccupancy(
    occupancy.sessionMetaByTableId,
    occupancy.orders,
  );
  return {
    sessionMetaByTableId: occupancy.sessionMetaByTableId,
    checkoutRequestedTableIds: occupancy.checkoutRequestedTableIds,
    checkoutRequestedAtByTableId: occupancy.checkoutRequestedAtByTableId,
    parties: occupancy.parties,
    partyMembers: occupancy.partyMembers,
    tableSummaries: buildWaiterBoardTableSummaries(
      stubTables,
      occupancy.orders,
      occupancy.sessionMetaByTableId,
    ),
    upcomingReservationByTableId,
  };
}

export async function fetchWaiterTablePageModel(
  admin: SupabaseClient,
  restaurantId: string,
  tableId: string,
  options: { includeOpenTableDefaults?: boolean } = {},
) {
  return loadWaiterTablePageModel(admin, restaurantId, tableId, options);
}

export type KitchenBoardData = {
  orders: Order[];
  activeTableIds: string[];
  tableById: Map<string, RestaurantTableRow>;
  tables: RestaurantTableRow[];
  kitchen_ready_after_minutes: number;
  /** Sole kitchen-board menu catalog for thumbs + read-only detail. */
  menu_catalog_by_id: KitchenBoardMenuCatalogById;
};

export type KitchenBoardLiveData = {
  orders: Order[];
  menu_catalog_by_id: KitchenBoardMenuCatalogById;
};

async function loadKitchenBoardOrdersSlice(
  admin: SupabaseClient,
  restaurantId: string,
  hasActiveSessions: boolean,
): Promise<KitchenBoardLiveData> {
  const rawOrders = hasActiveSessions
    ? await loadOrdersForActiveKitchenBoard(admin, restaurantId)
    : [];
  const menuItemIds = collectKitchenBoardMenuItemIds(rawOrders);
  type KitchenBoardJoinedMenuRow = KitchenBoardMenuCatalogDbRow & {
    category_id: string | null;
    print_station_ids?: string[] | null;
  };
  let joinedMenuRows: KitchenBoardJoinedMenuRow[] = [];
  if (menuItemIds.length > 0) {
    const perChunk = await Promise.all(
      chunkForPostgrestIn(menuItemIds).map(async (chunk) => {
        const { data: menuRows } = await admin
          .from('menu_items')
          .select(`${KITCHEN_BOARD_MENU_CATALOG_SELECT}, category_id, print_station_ids`)
          .eq('restaurant_id', restaurantId)
          .in('id', chunk);
        return (menuRows || []) as KitchenBoardJoinedMenuRow[];
      }),
    );
    joinedMenuRows = perChunk.flat();
  }
  const orders = await enrichKitchenOrdersWithStations(
    admin,
    restaurantId,
    rawOrders,
    joinedMenuRows,
  );
  const menu_catalog_by_id: KitchenBoardMenuCatalogById =
    joinedMenuRows.length > 0 ? kitchenBoardMenuCatalogFromRows(joinedMenuRows) : {};
  return { orders, menu_catalog_by_id };
}

/** Lightweight kitchen live slice for Realtime doorbells and post-action refreshes (no floor tables or store config). */
export async function fetchKitchenBoardLive(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<KitchenBoardLiveData> {
  const { data: sessions } = await admin
    .from('table_sessions')
    .select('id')
    .eq('restaurant_id', restaurantId)
    .in('status', ['open', 'billing']);

  return loadKitchenBoardOrdersSlice(admin, restaurantId, (sessions || []).length > 0);
}

export async function fetchKitchenBoard(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<KitchenBoardData> {
  const [{ data: sessions }, { data: tableRows }, { data: restaurant }] =
    await Promise.all([
      admin
        .from('table_sessions')
        .select('id, table_id')
        .eq('restaurant_id', restaurantId)
        .in('status', ['open', 'billing']),
      admin
        .from('restaurant_tables')
        .select('id, display_name, sort_order, seat_min, seat_max')
        .eq('restaurant_id', restaurantId)
        .is('deleted_at', null),
      admin
        .from('restaurants')
        .select('print_agent_config')
        .eq('id', restaurantId)
        .maybeSingle(),
    ]);

  const activeSessionIds = Array.from(
    new Set((sessions || []).map((s) => s.id as string).filter(Boolean)),
  );
  const { orders, menu_catalog_by_id } = await loadKitchenBoardOrdersSlice(
    admin,
    restaurantId,
    activeSessionIds.length > 0,
  );
  const tableById = new Map((tableRows || []).map((t) => [t.id as string, t as RestaurantTableRow]));
  const activeTableIds = Array.from(
    new Set(
      (sessions || [])
        .map((s) => s.table_id as string)
        .filter(Boolean),
    ),
  ).sort((a, b) => {
    const ta = tableById.get(a);
    const tb = tableById.get(b);
    if (ta && tb) return compareRestaurantTables(ta, tb);
    return a.localeCompare(b);
  });

  return {
    orders,
    activeTableIds,
    tableById,
    tables: (tableRows || []) as RestaurantTableRow[],
    kitchen_ready_after_minutes: kitchenReadyAfterMinutesFromConfig(
      restaurant?.print_agent_config,
    ),
    menu_catalog_by_id,
  };
}

/** Full board — floor static + live occupancy (SSR, resume, mutation, list re-entry). */
export async function fetchWaiterBoard(admin: SupabaseClient, restaurantId: string) {
  const [occupancy, { data: tableRows }, { data: groupRows }, { data: memberRows }, { data: buffetRows }, upcomingReservationByTableId] =
    await Promise.all([
      loadWaiterBoardOccupancyCore(admin, restaurantId),
      admin
        .from('restaurant_tables')
        .select('id, display_name, sort_order, seat_min, seat_max')
        .eq('restaurant_id', restaurantId)
        .is('deleted_at', null),
      admin
        .from('restaurant_table_groups')
        .select('id, restaurant_id, name, remarks, sort_order, created_at, is_takeaway')
        .eq('restaurant_id', restaurantId)
        .order('sort_order', { ascending: true })
        .order('created_at', { ascending: true }),
      admin
        .from('restaurant_table_group_members')
        .select('group_id, table_id, restaurant_id')
        .eq('restaurant_id', restaurantId),
      admin
        .from('buffets')
        .select('id, restaurant_id, name, is_active, description, created_at, updated_at')
        .eq('restaurant_id', restaurantId)
        .order('name'),
      loadUpcomingWaiterReservationHints(admin, restaurantId),
    ]);

  const tables = (tableRows || []) as RestaurantTableRow[];
  const buffets = (buffetRows || []) as Buffet[];
  const restaurantHasActiveBuffets = buffets.some((b) => b.is_active);
  const openTableDefaults = restaurantHasActiveBuffets
    ? {
        buffets,
        buffetPricesByBuffetId: await resolveOpenTableBuffetPrices(
          admin,
          restaurantId,
          buffets,
          false,
        ),
      }
    : null;

  return {
    sessionMetaByTableId: occupancy.sessionMetaByTableId,
    checkoutRequestedTableIds: occupancy.checkoutRequestedTableIds,
    checkoutRequestedAtByTableId: occupancy.checkoutRequestedAtByTableId,
    tables,
    groups: sortTableGroups((groupRows || []) as RestaurantTableGroup[]),
    members: (memberRows || []) as RestaurantTableGroupMember[],
    parties: occupancy.parties,
    partyMembers: occupancy.partyMembers,
    tableSummaries: buildWaiterBoardTableSummaries(
      tables,
      occupancy.orders,
      occupancy.sessionMetaByTableId,
    ),
    restaurantHasActiveBuffets,
    openTableDefaults,
    upcomingReservationByTableId,
  };
}

export async function fetchWaiterTableActionTargets(
  admin: SupabaseClient,
  restaurantId: string,
  sourceTableId: string,
  operation: 'transfer' | 'merge',
): Promise<RestaurantTableRow[]> {
  const [{ data: sessions }, { data: tableRows }, checkoutRequested, partyLoaded] =
    await Promise.all([
      admin
        .from('table_sessions')
        .select('id, table_id, opened_at, status, opened_by_user_id, opened_by_name, ordering_channel')
        .eq('restaurant_id', restaurantId)
        .in('status', ['open', 'billing']),
      admin
        .from('restaurant_tables')
        .select('id, display_name, sort_order, seat_min, seat_max')
        .eq('restaurant_id', restaurantId)
        .is('deleted_at', null),
      fetchCheckoutRequestedBoard(admin, restaurantId),
      loadTablePartyGroups(admin, restaurantId),
    ]);

  const tables = sortRestaurantTables((tableRows || []) as RestaurantTableRow[]);
  const sessionMetaByTableId = buildActiveSessionMetaByTableId(
    (sessions || []) as WaiterTableSessionRow[],
  );
  return filterWaiterTableActionTargets(
    tables,
    sourceTableId,
    operation,
    sessionMetaByTableId,
    checkoutRequested.tableIds,
    tablePartyMemberTableIds(partyLoaded.partyMembers),
  );
}

/** SSR initial kitchen board — deduped per request via React.cache. */
export const loadKitchenBoardInitial = cache(async (restaurantId: string) => {
  const admin = createAdminClient();
  return fetchKitchenBoard(admin, restaurantId);
});
