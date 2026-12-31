import { fetchInPostgrestChunks } from '@/lib/waiter-board-active-orders';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseRestaurantTimeZone } from '@/lib/zoned-time';
import { AUDIT_EVENT, scheduleStaffRecordAudit } from '@/lib/audit';
import type { KitchenLineAuditItem } from '@/lib/audit/builders/staff-operations';
import { loadMenuCategoriesForEnqueue } from '@/lib/menu-categories-server';
import { isBuffetBaseItem } from '@/lib/order-items';
import { isUuid } from '@/lib/print-agent-auth';
import { orderItemAuditLabel } from '@/lib/audit/order-item-audit-label';
import { persistOrderItemsUpdate } from '@/lib/order-item-void/persist-order-items-update';
import {
  effectiveItemStatus,
  isKitchenReadyRailStatus,
  normalizeOrderItemStatus,
} from '@/lib/order-status';
import { kitchenReadyAfterMinutesFromConfig } from '@/lib/print-agent-config';
import { parseTableIdParam } from '@/lib/restaurant-tables';
import {
  enqueueStationTicketsForPrepSelection,
  type PrepEnqueueCategoryRow,
  type PrepEnqueueMenuRow,
  type PrepEnqueueOrderRow,
  type PrepSelection,
} from '@/lib/station-ticket-prep-enqueue';
import type { RestaurantEnqueueRow, StationRow } from '@/lib/station-ticket-enqueue';
import type { Order, OrderItem } from '@/types';

export type KitchenStaffActor = {
  userId: string;
  role: string;
  fallbackEmail?: string | null;
};

export type KitchenActionTimings = {
  queryMs: number;
  enqueueMs: number;
};

export function formatKitchenServerTimingHeader(input: {
  authMs: number;
  queryMs?: number;
  enqueueMs?: number;
  totalMs: number;
}): string {
  const parts = [`auth;dur=${input.authMs.toFixed(1)}`];
  if (input.queryMs !== undefined) parts.push(`query;dur=${input.queryMs.toFixed(1)}`);
  if (input.enqueueMs !== undefined) parts.push(`enqueue;dur=${input.enqueueMs.toFixed(1)}`);
  parts.push(`total;dur=${input.totalMs.toFixed(1)}`);
  return parts.join(', ');
}

function scheduleKitchenLineAudit(params: {
  admin: SupabaseClient;
  restaurantId: string;
  actor: KitchenStaffActor;
  eventKey: typeof AUDIT_EVENT.KITCHEN_PREP | typeof AUDIT_EVENT.KITCHEN_PREP_REPRINT | typeof AUDIT_EVENT.KITCHEN_SERVE;
  orderId: string;
  tableName: string;
  items: KitchenLineAuditItem[];
}): void {
  if (params.items.length === 0) return;
  scheduleStaffRecordAudit(params.admin, params.eventKey, {
    restaurantId: params.restaurantId,
    userId: params.actor.userId,
    role: params.actor.role,
    fallbackEmail: params.actor.fallbackEmail,
    context: {
      orderId: params.orderId,
      tableName: params.tableName,
      items: params.items,
    },
  });
}

export type KitchenLineSelection = {
  orderId: string;
  itemIndex: number;
};

type OrderRow = {
  id: string;
  restaurant_id: string;
  table_id: string;
  display_name: string | null;
  status: Order['status'];
  items: OrderItem[] | null;
  session_id: string | null;
  created_at: string;
  updated_at: string;
};

type StationActionPreload =
  | {
      ok: true;
      restaurant: RestaurantEnqueueRow;
      station: StationRow;
      orders: OrderRow[];
      orderById: Map<string, OrderRow>;
      menuRows: PrepEnqueueMenuRow[];
      categories: PrepEnqueueCategoryRow[];
    }
  | { ok: false; status: number; error: string; message?: string };

/**
 * Sole parallel preload for kitchen prep & reprint:
 * loads restaurant config, selected orders, target station, categories, and menu routing in 1 round.
 */
async function loadKitchenStationActionContext(params: {
  admin: SupabaseClient;
  restaurantId: string;
  printStationId: string;
  orderIds: string[];
}): Promise<StationActionPreload> {
  const { admin, restaurantId, printStationId, orderIds } = params;

  const [restaurantRes, ordersRes, stationRes, categories] = await Promise.all([
    admin
      .from('restaurants')
      .select('id, print_locale, print_agent_config, timezone')
      .eq('id', restaurantId)
      .maybeSingle(),
    fetchInPostgrestChunks<OrderRow>(orderIds, (chunk) =>
      admin
        .from('orders')
        .select('id, restaurant_id, table_id, display_name, status, items, session_id, created_at, updated_at')
        .eq('restaurant_id', restaurantId)
        .in('id', chunk),
    ),
    admin
      .from('print_stations')
      .select('id, name_pt, name_en, name_zh, kitchen_enabled')
      .eq('id', printStationId)
      .eq('restaurant_id', restaurantId)
      .maybeSingle(),
    loadMenuCategoriesForEnqueue(restaurantId),
  ]);

  if (restaurantRes.error || !restaurantRes.data) {
    return { ok: false, status: 404, error: 'restaurant_not_found' };
  }
  if (ordersRes.error) {
    return { ok: false, status: 500, error: 'order_lookup_failed', message: ordersRes.error.message };
  }
  if (stationRes.error) {
    return { ok: false, status: 500, error: 'stations_lookup_failed', message: stationRes.error.message };
  }
  if (!stationRes.data) {
    return { ok: false, status: 404, error: 'station_not_found' };
  }

  const orders = (ordersRes.data || []) as OrderRow[];
  const orderById = new Map(orders.map((row) => [row.id, row]));
  if (orderById.size !== orderIds.length) {
    return { ok: false, status: 404, error: 'order_not_found' };
  }

  const neededMenuIds = Array.from(
    new Set(
      orders.flatMap((order) =>
        (Array.isArray(order.items) ? order.items : [])
          .filter((item) => !isBuffetBaseItem(item) && typeof item?.id === 'string' && isUuid(item.id))
          .map((item) => item.id),
      ),
    ),
  );
  const menuRes =
    neededMenuIds.length > 0
      ? await fetchInPostgrestChunks<PrepEnqueueMenuRow>(neededMenuIds, (chunk) =>
          admin
            .from('menu_items')
            .select('id, category_id, print_station_ids, item_code')
            .eq('restaurant_id', restaurantId)
            .in('id', chunk),
        )
      : { data: [] as PrepEnqueueMenuRow[], error: null };
  if (menuRes.error) {
    return { ok: false, status: 500, error: 'menu_lookup_failed', message: menuRes.error.message };
  }

  return {
    ok: true,
    restaurant: {
      id: restaurantRes.data.id as string,
      print_locale: (restaurantRes.data.print_locale as string | null) ?? null,
      timezone: parseRestaurantTimeZone(restaurantRes.data.timezone),
      print_agent_config: restaurantRes.data.print_agent_config,
    },
    station: stationRes.data as StationRow,
    orders,
    orderById,
    menuRows: (menuRes.data || []) as PrepEnqueueMenuRow[],
    categories,
  };
}

function parseSelections(raw: unknown): KitchenLineSelection[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const out: KitchenLineSelection[] = [];
  const seen = new Set<string>();
  for (const row of raw) {
    if (!row || typeof row !== 'object') return null;
    const orderIdRaw =
      typeof (row as { order_id?: unknown }).order_id === 'string'
        ? (row as { order_id: string }).order_id
        : typeof (row as { orderId?: unknown }).orderId === 'string'
          ? (row as { orderId: string }).orderId
          : null;
    const itemIndexRaw =
      typeof (row as { item_index?: unknown }).item_index === 'number'
        ? (row as { item_index: number }).item_index
        : typeof (row as { itemIndex?: unknown }).itemIndex === 'number'
          ? (row as { itemIndex: number }).itemIndex
          : null;
    if (!orderIdRaw || itemIndexRaw == null) return null;
    if (!Number.isInteger(itemIndexRaw) || itemIndexRaw < 0) return null;
    const orderId = parseTableIdParam(orderIdRaw);
    if (!orderId) return null;
    const key = `${orderId}:${itemIndexRaw}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ orderId, itemIndex: itemIndexRaw });
  }
  return out.length > 0 ? out : null;
}

/** Accept `{ selections }` or a single `{ order_id, item_index }`. */
export function parseKitchenLineSelections(body: unknown): KitchenLineSelection[] | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const o = body as Record<string, unknown>;
  if (Array.isArray(o.selections)) return parseSelections(o.selections);
  return parseSelections([o]);
}

export async function applyKitchenPrep(params: {
  admin: SupabaseClient;
  restaurantId: string;
  printStationId: string;
  selections: KitchenLineSelection[];
  actor?: KitchenStaffActor;
}): Promise<
  | { ok: true; printed_tables: string[]; errors?: string[]; timings: KitchenActionTimings }
  | { ok: false; status: number; error: string; message?: string }
> {
  const { admin, restaurantId, selections, actor } = params;
  const printStationId = parseTableIdParam(params.printStationId);
  if (!printStationId) {
    return { ok: false, status: 400, error: 'invalid_print_station_id' };
  }
  if (selections.length === 0) {
    return { ok: false, status: 400, error: 'selections_required' };
  }

  const orderIds = Array.from(new Set(selections.map((s) => s.orderId)));
  const tQueryStart = performance.now();
  const ctx = await loadKitchenStationActionContext({
    admin,
    restaurantId,
    printStationId,
    orderIds,
  });
  const queryMs = performance.now() - tQueryStart;
  if (!ctx.ok) return ctx;

  const nowIso = new Date().toISOString();
  const nextByOrder = new Map<string, { row: OrderRow; items: OrderItem[] }>();
  const prepItems: KitchenLineAuditItem[] = [];
  const firstOrderId = selections[0]?.orderId ?? '';

  for (const sel of selections) {
    const row = ctx.orderById.get(sel.orderId)!;
    const working = nextByOrder.get(sel.orderId) ?? {
      row,
      items: [...((row.items || []) as OrderItem[])],
    };
    const item = working.items[sel.itemIndex];
    if (!item) {
      return { ok: false, status: 400, error: 'item_index_out_of_range' };
    }
    if (isBuffetBaseItem(item)) {
      return { ok: false, status: 400, error: 'buffet_base_not_prepable' };
    }
    const stored = normalizeOrderItemStatus(item, row.status);
    if (stored === 'voided') {
      return { ok: false, status: 400, error: 'item_voided' };
    }
    if (stored === 'done') {
      return { ok: false, status: 400, error: 'item_already_done' };
    }
    if (stored !== 'pending') {
      return { ok: false, status: 409, error: 'item_not_pending' };
    }

    prepItems.push({
      itemName: orderItemAuditLabel(item),
      qty: Math.max(1, Number(item.qty) || 1),
    });

    working.items[sel.itemIndex] = {
      ...item,
      item_status: 'cooking',
      started_at: nowIso,
    };
    nextByOrder.set(sel.orderId, working);
  }

  const persistedResults = await Promise.all(
    Array.from(nextByOrder.values()).map(({ row, items }) =>
      persistOrderItemsUpdate(admin, {
        orderId: row.id,
        restaurantId,
        updatedAt: row.updated_at,
        items,
        orderStatusFallback: row.status,
      }),
    ),
  );
  if (persistedResults.some((res) => !res.ok)) {
    return { ok: false, status: 409, error: 'conflict' };
  }

  const updatedOrders: PrepEnqueueOrderRow[] = ctx.orders.map((row) => {
    const updated = nextByOrder.get(row.id);
    return updated ? { ...row, items: updated.items } : row;
  });

  const prepSelections: PrepSelection[] = selections.map((s) => ({
    orderId: s.orderId,
    itemIndex: s.itemIndex,
  }));

  const tEnqueueStart = performance.now();
  const printed = await enqueueStationTicketsForPrepSelection({
    admin,
    restaurant: ctx.restaurant,
    printStationId,
    selections: prepSelections,
    preloaded: {
      station: ctx.station,
      orders: updatedOrders,
      menuRows: ctx.menuRows,
      categories: ctx.categories,
    },
  });
  const enqueueMs = performance.now() - tEnqueueStart;

  const printedTables = Array.from(
    new Set(
      selections
        .map((s) => ctx.orderById.get(s.orderId)?.display_name?.trim() || '')
        .filter(Boolean),
    ),
  );

  if (actor && firstOrderId) {
    const tableName = printedTables.join(' · ') || '—';
    scheduleKitchenLineAudit({
      admin,
      restaurantId,
      actor,
      eventKey: AUDIT_EVENT.KITCHEN_PREP,
      orderId: firstOrderId,
      tableName,
      items: prepItems,
    });
  }

  if (!printed.ok) {
    return {
      ok: true,
      printed_tables: [],
      errors: [printed.code],
      timings: { queryMs, enqueueMs },
    };
  }

  return { ok: true, printed_tables: printedTables, timings: { queryMs, enqueueMs } };
}

export async function applyKitchenPrint(params: {
  admin: SupabaseClient;
  restaurantId: string;
  printStationId: string;
  selections: KitchenLineSelection[];
  actor?: KitchenStaffActor;
}): Promise<
  | { ok: true; printed_tables: string[]; errors?: string[]; timings: KitchenActionTimings }
  | { ok: false; status: number; error: string; message?: string }
> {
  const { admin, restaurantId, selections, actor } = params;
  const printStationId = parseTableIdParam(params.printStationId);
  if (!printStationId) {
    return { ok: false, status: 400, error: 'invalid_print_station_id' };
  }
  if (selections.length === 0) {
    return { ok: false, status: 400, error: 'selections_required' };
  }

  const orderIds = Array.from(new Set(selections.map((s) => s.orderId)));
  const tQueryStart = performance.now();
  const ctx = await loadKitchenStationActionContext({
    admin,
    restaurantId,
    printStationId,
    orderIds,
  });
  const queryMs = performance.now() - tQueryStart;
  if (!ctx.ok) return ctx;

  const readyAfterMinutes = kitchenReadyAfterMinutesFromConfig(ctx.restaurant.print_agent_config);
  const nowMs = Date.now();
  const reprintItems: KitchenLineAuditItem[] = [];
  const firstOrderId = selections[0]?.orderId ?? '';

  for (const sel of selections) {
    const row = ctx.orderById.get(sel.orderId)!;
    const items = (row.items || []) as OrderItem[];
    const item = items[sel.itemIndex];
    if (!item) {
      return { ok: false, status: 400, error: 'item_index_out_of_range' };
    }
    if (isBuffetBaseItem(item)) {
      return { ok: false, status: 400, error: 'buffet_base_not_printable' };
    }
    const stored = normalizeOrderItemStatus(item, row.status);
    if (stored === 'voided') {
      return { ok: false, status: 400, error: 'item_voided' };
    }
    if (stored === 'pending') {
      return { ok: false, status: 409, error: 'item_not_prepped' };
    }

    const effective = effectiveItemStatus({
      item,
      orderStatus: row.status,
      nowMs,
      readyAfterMinutes,
    });
    if (!isKitchenReadyRailStatus(effective)) {
      return { ok: false, status: 409, error: 'item_not_printable' };
    }

    reprintItems.push({
      itemName: orderItemAuditLabel(item),
      qty: Math.max(1, Number(item.qty) || 1),
    });
  }

  const prepSelections: PrepSelection[] = selections.map((s) => ({
    orderId: s.orderId,
    itemIndex: s.itemIndex,
  }));

  const tEnqueueStart = performance.now();
  const printed = await enqueueStationTicketsForPrepSelection({
    admin,
    restaurant: ctx.restaurant,
    printStationId,
    selections: prepSelections,
    preloaded: {
      station: ctx.station,
      orders: ctx.orders,
      menuRows: ctx.menuRows,
      categories: ctx.categories,
    },
  });
  const enqueueMs = performance.now() - tEnqueueStart;

  const printedTables = Array.from(
    new Set(
      selections
        .map((s) => ctx.orderById.get(s.orderId)?.display_name?.trim() || '')
        .filter(Boolean),
    ),
  );

  if (actor && firstOrderId && reprintItems.length > 0) {
    const tableName = printedTables.join(' · ') || '—';
    scheduleKitchenLineAudit({
      admin,
      restaurantId,
      actor,
      eventKey: AUDIT_EVENT.KITCHEN_PREP_REPRINT,
      orderId: firstOrderId,
      tableName,
      items: reprintItems,
    });
  }

  if (!printed.ok) {
    return {
      ok: true,
      printed_tables: [],
      errors: [printed.code],
      timings: { queryMs, enqueueMs },
    };
  }

  return { ok: true, printed_tables: printedTables, timings: { queryMs, enqueueMs } };
}

export async function applyKitchenServe(params: {
  admin: SupabaseClient;
  restaurantId: string;
  printAgentConfig: unknown;
  selections: KitchenLineSelection[];
  actor?: KitchenStaffActor;
}): Promise<
  | { ok: true; served: number }
  | { ok: false; status: number; error: string; message?: string }
> {
  const { admin, restaurantId, selections, actor } = params;
  if (selections.length === 0) {
    return { ok: false, status: 400, error: 'selections_required' };
  }

  const readyAfterMinutes = kitchenReadyAfterMinutesFromConfig(params.printAgentConfig);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const orderIds = Array.from(new Set(selections.map((s) => s.orderId)));
  const { data: orderRows, error: oErr } = await fetchInPostgrestChunks<
    Pick<OrderRow, 'id' | 'restaurant_id' | 'status' | 'items' | 'updated_at' | 'display_name'>
  >(orderIds, (chunk) =>
    admin
      .from('orders')
      .select('id, restaurant_id, status, items, updated_at, display_name')
      .eq('restaurant_id', restaurantId)
      .in('id', chunk),
  );

  if (oErr) {
    return { ok: false, status: 500, error: 'order_lookup_failed', message: oErr.message };
  }

  const orderById = new Map(
    (orderRows || []).map((row) => [
      row.id as string,
      row as Pick<OrderRow, 'id' | 'restaurant_id' | 'status' | 'items' | 'updated_at' | 'display_name'>,
    ]),
  );
  if (orderById.size !== orderIds.length) {
    return { ok: false, status: 404, error: 'order_not_found' };
  }

  const nextByOrder = new Map<
    string,
    {
      row: Pick<OrderRow, 'id' | 'restaurant_id' | 'status' | 'items' | 'updated_at' | 'display_name'>;
      items: OrderItem[];
    }
  >();
  let served = 0;
  const serveItems: KitchenLineAuditItem[] = [];
  const firstOrderId = selections[0]?.orderId ?? '';

  for (const sel of selections) {
    const row = orderById.get(sel.orderId)!;
    const working = nextByOrder.get(sel.orderId) ?? {
      row,
      items: [...((row.items || []) as OrderItem[])],
    };
    const item = working.items[sel.itemIndex];
    if (!item) {
      return { ok: false, status: 400, error: 'item_index_out_of_range' };
    }
    if (isBuffetBaseItem(item)) {
      return { ok: false, status: 400, error: 'buffet_base_not_servable' };
    }

    const stored = normalizeOrderItemStatus(item, row.status);
    if (stored === 'voided') {
      return { ok: false, status: 400, error: 'item_voided' };
    }
    if (stored === 'done') {
      return { ok: false, status: 400, error: 'item_already_done' };
    }

    const effective = effectiveItemStatus({
      item,
      orderStatus: row.status,
      nowMs,
      readyAfterMinutes,
    });
    if (effective !== 'ready') {
      return { ok: false, status: 400, error: 'item_not_ready' };
    }

    serveItems.push({
      itemName: orderItemAuditLabel(item),
      qty: Math.max(1, Number(item.qty) || 1),
    });

    // Single write path: cooking/ready → done (never write ready).
    working.items[sel.itemIndex] = {
      ...item,
      item_status: 'done',
      done_at: nowIso,
      started_at: item.started_at || nowIso,
    };
    nextByOrder.set(sel.orderId, working);
    served += 1;
  }

  for (const { row, items } of Array.from(nextByOrder.values())) {
    const persisted = await persistOrderItemsUpdate(admin, {
      orderId: row.id,
      restaurantId,
      updatedAt: row.updated_at,
      items,
      orderStatusFallback: row.status,
    });
    if (!persisted.ok) {
      return { ok: false, status: 409, error: 'conflict' };
    }
  }

  if (actor && firstOrderId && serveItems.length > 0) {
    const tableName =
      Array.from(
        new Set(
          selections
            .map((s) => orderById.get(s.orderId)?.display_name?.trim() || '')
            .filter(Boolean),
        ),
      ).join(' · ') || '—';
    scheduleKitchenLineAudit({
      admin,
      restaurantId,
      actor,
      eventKey: AUDIT_EVENT.KITCHEN_SERVE,
      orderId: firstOrderId,
      tableName,
      items: serveItems,
    });
  }

  return { ok: true, served };
}
