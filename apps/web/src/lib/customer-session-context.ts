import type { RestaurantTimeZone } from '@/lib/zoned-time';
import type { IndividualTicketInfo } from '@/lib/individual-checkout';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { SessionCollectedPayment } from '@/lib/checkout-session-payments';
import type { BillSplit, Order, TableSession } from '@/types';
import { filterOrdersForCustomerDisplay } from '@/lib/customer-orders-display';
import {
  loadKitchenEnabledStationIds,
  type CustomerKitchenProgress,
} from '@/lib/kitchen-progress-display';
import {
  type GuestOrderingNotice,
} from '@/lib/guest-ordering-notice';
import type { GuestWelcomeConfig } from '@/lib/guest-welcome';
import { kitchenReadyAfterMinutesFromConfig } from '@/lib/print-agent-config';
import { normalizeOrderingChannel } from '@/lib/instore-takeaway';
import { currentTableBuffet } from '@/lib/buffet-order';
import { parseTableIdParam, tableIdsEqual } from '@/lib/restaurant-tables';
import type { PublicRestaurantId } from '@/lib/permissions/authorized-restaurant-id';
import type {
  WaiterTableDetailData,
  WaiterTablePageModel,
} from '@/lib/waiter-table-detail-types';

type AdminClient = SupabaseClient;

export type CustomerRestaurantRow = {
  id: PublicRestaurantId;
  name: string;
  slug: string;
  logo_url?: string | null;
  cover_url?: string | null;
  address?: string | null;
  phone?: string | null;
  geo_latitude?: number | null;
  geo_longitude?: number | null;
  order_radius_meters?: number | null;
  feature_flags?: Record<string, boolean> | null;
  order_cooldown_seconds?: number | null;
  buffet_service_mode?: string | null;
  timezone: RestaurantTimeZone;
  business_hours?: unknown;
  guest_order_stop?: unknown;
  storefront_intro?: unknown;
  guest_ordering_notice?: GuestOrderingNotice | null;
  guest_welcome_config?: GuestWelcomeConfig | null;
  /** Sushi round columns — SSR gate only; classic ignores. */
  sushi_round_ordering_enabled?: boolean | null;
  sushi_per_person_per_round_cap?: number | null;
  sushi_round_confirm_timeout_seconds?: number | null;
  sushi_round_cooldown_seconds?: number | null;
  sushi_menu_vegetarian_filter_enabled?: boolean | null;
  sushi_menu_allergen_filter_enabled?: boolean | null;
};

export type CustomerResolvedTableContext = {
  tableId: string;
  displayName: string;
  activeSession: TableSession | null;
};

/** Same shape as GET /api/restaurants/[slug]/customer/session and menu SSR props. */
export type CustomerSessionContext = {
  table_id: string;
  display_name: string;
  active_session: TableSession | null;
  recent_orders: Order[];
  /** Present on full scope when restaurant has kitchen stations (guest progress). */
  kitchen_progress?: CustomerKitchenProgress | null;
};

export type CustomerBillCollectedPayment = SessionCollectedPayment;

export type CustomerBillContext = {
  table_id: string;
  display_name: string;
  active_session: TableSession | null;
  orders: Order[];
  existing_split: BillSplit | null;
  collected_payments: CustomerBillCollectedPayment[];
  /** Together-group size for this table (0 = not in a party). */
  party_member_count: number;
  /**
   * Individual-checkout sessions only: call state of each ticket (`mine` = asking phone).
   * Always [] otherwise. Never carries the phone id.
   */
  individual_tickets: IndividualTicketInfo[];
};

/**
 * Session read scope (one CustomerSessionContext shape):
 * - gate: table + thin active session; recent_orders always []
 * - full: gate fields + recent orders for footer / ordered drawer
 */
export type CustomerSessionScope = 'gate' | 'full';

export function parseCustomerSessionScope(
  value: string | null | undefined,
): CustomerSessionScope {
  return value === 'gate' ? 'gate' : 'full';
}

/**
 * Bill read scope (one CustomerBillContext shape).
 * Historically `live` omitted split/ledger; that half-model is removed — both values
 * load the same full fields (orders + existing_split + collected_payments).
 */
export type CustomerBillScope = 'live' | 'full';

export function parseCustomerBillScope(value: string | null | undefined): CustomerBillScope {
  return value === 'live' ? 'live' : 'full';
}

/**
 * Apply a scoped session response onto prior client state.
 * Gate must not wipe same-session orders; session id change / close clears them.
 */
export function applyCustomerSessionScopeMerge(
  previous: CustomerSessionContext | null,
  incoming: CustomerSessionContext,
  scope: CustomerSessionScope,
): CustomerSessionContext {
  if (scope === 'full') return incoming;

  const prevSessionId = previous?.active_session?.id ?? null;
  const nextSessionId = incoming.active_session?.id ?? null;
  if (!nextSessionId || nextSessionId !== prevSessionId) {
    return { ...incoming, recent_orders: [], kitchen_progress: null };
  }
  return {
    ...incoming,
    recent_orders: previous?.recent_orders ?? [],
    kitchen_progress: previous?.kitchen_progress ?? null,
  };
}

/** Columns needed for guest ordering gate + menu session identity (+ current buffet for dish prices). */
const CUSTOMER_SESSION_SELECT =
  'id, restaurant_id, table_id, status, opened_at, ordering_channel, current_buffet_id:table_session_current_buffet_id';

/** Columns needed for menu footer / ordered drawer (billable lines + display). */
const CUSTOMER_SESSION_ORDER_SELECT =
  'id, restaurant_id, session_id, table_id, display_name, status, items, total_amount, created_at, updated_at';

const CUSTOMER_TABLE_SELECT =
  'id, restaurant_id, display_name, sort_order, deleted_at, created_at';

export type CustomerTableIdRequest =
  | { kind: 'by_id'; tableId: string }
  | { kind: 'default' }
  | { kind: 'invalid' };

/** How to resolve table_id from menu/bill query params (testable, no I/O). */
export function resolveCustomerTableIdRequest(
  tableIdParam?: string | null,
): CustomerTableIdRequest {
  const rawTableId = tableIdParam?.trim() || '';
  const parsedTableId = rawTableId ? parseTableIdParam(rawTableId) : null;
  if (rawTableId && !parsedTableId) return { kind: 'invalid' };
  if (parsedTableId) return { kind: 'by_id', tableId: parsedTableId };
  return { kind: 'default' };
}

async function loadCustomerTableRow(
  admin: AdminClient,
  restaurantId: string,
  request: CustomerTableIdRequest,
): Promise<{ id: string; display_name: string } | null> {
  if (request.kind === 'invalid') return null;

  let query = admin
    .from('restaurant_tables')
    .select(CUSTOMER_TABLE_SELECT)
    .eq('restaurant_id', restaurantId)
    .is('deleted_at', null);

  if (request.kind === 'by_id') {
    query = query.eq('id', request.tableId);
  } else {
    query = query.order('sort_order').limit(1);
  }

  const { data, error } = await query.maybeSingle();
  if (error) throw new Error(`customer table read failed: ${error.message}`);
  return data ? { id: data.id as string, display_name: data.display_name as string } : null;
}

/** `null` only means the table does not exist; throws when a read fails. */
export async function resolveCustomerTableContext(params: {
  admin: AdminClient;
  restaurantId: string;
  tableIdParam?: string | null;
}): Promise<CustomerResolvedTableContext | null> {
  const { admin, restaurantId, tableIdParam } = params;
  const tableRequest = resolveCustomerTableIdRequest(tableIdParam);
  const requestedTable = await loadCustomerTableRow(admin, restaurantId, tableRequest);
  if (!requestedTable) return null;

  const { data: activeSession, error } = await admin
    .from('table_sessions')
    .select(CUSTOMER_SESSION_SELECT)
    .eq('restaurant_id', restaurantId)
    .eq('table_id', requestedTable.id)
    .in('status', ['open', 'billing'])
    .order('opened_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`customer table session read failed: ${error.message}`);

  return {
    tableId: requestedTable.id,
    displayName: requestedTable.display_name,
    activeSession: (activeSession as TableSession | null) || null,
  };
}

/** Map staff table detail slice to customer menu session shape (client boot bridge). */
export function customerSessionContextFromWaiterDetail(
  tableId: string,
  detail: Pick<WaiterTableDetailData, 'table' | 'sessionMeta' | 'orders'>,
): CustomerSessionContext | null {
  const table = detail.table;
  if (!table || !tableIdsEqual(table.id, tableId)) return null;

  const sessionMeta = detail.sessionMeta;
  const restaurantId = detail.orders[0]?.restaurant_id ?? '';
  // Sole staff→menu session stamp: include open-time ordering_channel (never drop it).
  const active_session: TableSession | null = sessionMeta
    ? {
        id: sessionMeta.sessionId,
        restaurant_id: restaurantId,
        table_id: table.id,
        status: sessionMeta.status,
        opened_at: sessionMeta.openedAt,
        ordering_channel: normalizeOrderingChannel(sessionMeta.orderingChannel),
        current_buffet_id: currentTableBuffet(detail.orders)?.buffetId ?? null,
      }
    : null;

  return {
    table_id: table.id,
    display_name: table.display_name,
    active_session,
    recent_orders: active_session ? detail.orders : [],
    kitchen_progress: null,
  };
}

/**
 * Sole merge for parent/waiter seed vs current/published session context.
 * Same table + same session: adopt parent `recent_orders` when parent has them;
 * never wipe a non-empty current list with an empty parent (occupied chrome stub).
 * Same-session identical order identity → keep `current` (stable ref; avoids overlay loops).
 * Session change: take the parent whole. Headcount still sole via
 * `sessionGuestCountForLimits(recent_orders)` — no parallel guest counter.
 */
export function sessionOrdersIdentity(
  orders: Array<Pick<Order, 'id' | 'updated_at'>>,
): string {
  return orders.map((row) => `${row.id}:${row.updated_at ?? ''}`).join('|');
}

export function adoptCustomerSessionParentSeed(
  current: CustomerSessionContext | null,
  parent: CustomerSessionContext | null,
  tableId: string,
): CustomerSessionContext | null {
  if (!parent || parent.table_id !== tableId) return current;
  if (!current || current.table_id !== tableId) return parent;

  const currentSessionId = current.active_session?.id ?? null;
  const parentSessionId = parent.active_session?.id ?? null;
  if (parentSessionId !== currentSessionId) {
    // Idle/stale parent (no session) must not demote an occupied current/published seed.
    if (parentSessionId == null) return current;
    return parent;
  }

  if (parent.recent_orders.length === 0 && current.recent_orders.length > 0) {
    return {
      ...current,
      active_session: parent.active_session ?? current.active_session,
      display_name: parent.display_name || current.display_name,
    };
  }

  if (
    sessionOrdersIdentity(parent.recent_orders) ===
      sessionOrdersIdentity(current.recent_orders) &&
    (parent.display_name || current.display_name) === current.display_name &&
    (parent.active_session?.id ?? null) === currentSessionId
  ) {
    return current;
  }

  return {
    ...current,
    active_session: parent.active_session ?? current.active_session,
    display_name: parent.display_name || current.display_name,
    recent_orders: parent.recent_orders,
    kitchen_progress: parent.kitchen_progress ?? current.kitchen_progress,
  };
}

/**
 * Menu entry boot: published staff mutation cache wins session meta over SSR when
 * it carries an active session; same-session parent/SSR orders fill an empty
 * published chrome stub via {@link adoptCustomerSessionParentSeed}.
 */
export function resolveCustomerSessionBootContext(params: {
  tableId: string;
  ssrContext: CustomerSessionContext | null;
  publishedModel?: WaiterTablePageModel | null;
}): CustomerSessionContext | null {
  const fromPublished = params.publishedModel
    ? customerSessionContextFromWaiterDetail(params.tableId, params.publishedModel.detail)
    : null;
  if (fromPublished?.active_session) {
    return (
      adoptCustomerSessionParentSeed(fromPublished, params.ssrContext, params.tableId) ??
      fromPublished
    );
  }
  return params.ssrContext;
}

export async function loadCustomerSessionContext(params: {
  admin: AdminClient;
  restaurantId: string;
  tableIdParam?: string | null;
  /** Default full — menu SSR and legacy callers keep orders. */
  scope?: CustomerSessionScope;
}): Promise<CustomerSessionContext | null> {
  const scope = params.scope ?? 'full';
  const tableContext = await resolveCustomerTableContext(params);
  if (!tableContext) return null;

  if (scope !== 'full') {
    return {
      table_id: tableContext.tableId,
      display_name: tableContext.displayName,
      active_session: tableContext.activeSession,
      recent_orders: [],
      kitchen_progress: null,
    };
  }

  const sessionId = tableContext.activeSession?.id;
  const [rawOrders, enabledStationIds, restaurantRow] = await Promise.all([
    sessionId
      ? loadCustomerSessionOrders({
          admin: params.admin,
          restaurantId: params.restaurantId,
          sessionId,
          ascending: false,
          limit: 20,
        })
      : Promise.resolve([] as Order[]),
    loadKitchenEnabledStationIds(params.admin, params.restaurantId),
    params.admin
      .from('restaurants')
      .select('print_agent_config')
      .eq('id', params.restaurantId)
      .maybeSingle(),
  ]);

  // Dynamic import keeps this server-only module out of client bundles that import
  // customer-session-context helpers/types (useCustomerSessionContext / MenuOrderingController).
  const recent_orders =
    rawOrders.length > 0
      ? await (
          await import('@/lib/kitchen-order-station-enrich')
        ).enrichKitchenOrdersWithStations(params.admin, params.restaurantId, rawOrders)
      : [];

  const kitchen_progress: CustomerKitchenProgress | null =
    enabledStationIds.length > 0
      ? {
          ready_after_minutes: kitchenReadyAfterMinutesFromConfig(
            restaurantRow.data?.print_agent_config,
          ),
          enabled_station_ids: enabledStationIds,
        }
      : null;

  return {
    table_id: tableContext.tableId,
    display_name: tableContext.displayName,
    active_session: tableContext.activeSession,
    recent_orders,
    kitchen_progress,
  };
}

export async function loadCustomerSessionOrders(params: {
  admin: AdminClient;
  restaurantId: string;
  sessionId: string;
  ascending?: boolean;
  limit?: number;
}): Promise<Order[]> {
  const { admin, restaurantId, sessionId, ascending = true, limit } = params;
  let query = admin
    .from('orders')
    .select(CUSTOMER_SESSION_ORDER_SELECT)
    .eq('restaurant_id', restaurantId)
    .eq('session_id', sessionId)
    .order('created_at', { ascending });
  if (limit) query = query.limit(limit);
  const { data } = await query;
  return filterOrdersForCustomerDisplay((data || []) as Order[]);
}

export async function loadCustomerExistingSplit(params: {
  admin: AdminClient;
  sessionId: string;
  /** Closed-session settlement read: the paid plan is part of the final truth. */
  includePaid?: boolean;
}): Promise<BillSplit | null> {
  const { admin, sessionId, includePaid = false } = params;
  const { data } = await admin
    .from('bill_splits')
    .select('*')
    .eq('session_id', sessionId)
    .in('status', includePaid ? ['requested', 'confirmed', 'pending', 'paid'] : ['requested', 'confirmed', 'pending'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data as BillSplit | null) || null;
}
