import type { SupabaseClient } from '@supabase/supabase-js';
import type { OrderItem } from '@/types';
import { isMenuCatalogItem, orderItemBatchKey } from '@/lib/order-items';
import { loadMenuCategoriesForEnqueue } from '@/lib/menu-categories-server';
import { normalizeOrderItemStatus } from '@/lib/order-status';
import { resolveEffectivePrintStationIds } from '@/lib/print-station-resolve';
import { normalizePrintLocale, type PrintLocale } from '@/lib/i18n';
import {
  formatTopCategoryTicketHeader,
  menuLocalizedName,
  stationTicketLineNames,
  topLevelCategoryId,
  type MenuCategoryForStationTicket,
  type MenuItemForPrint,
} from '@/lib/menu-print-label';
import {
  isStationSlipShowCategoryGroupEnabled,
} from '@/lib/print-agent-config';
import {
  formatStationTicketOrderTime,
  guestCountFromTableOrders,
  stationTicketOrderTimeIso,
} from '@/lib/table-guest-count';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(s: string): boolean {
  return UUID_RE.test(s);
}

export type StationRow = {
  id: string;
  name_pt: string;
  name_en: string | null;
  name_zh: string | null;
  kitchen_enabled?: boolean;
};

export function stationLabelForLocale(st: StationRow, locale: PrintLocale): string {
  return (
    menuLocalizedName(
      { name_pt: st.name_pt, name_en: st.name_en, name_zh: st.name_zh },
      locale,
    ) || st.name_pt
  );
}

export type StationTicketJobPayload = {
  order_id: string;
  batch_id: string;
  print_station_id: string;
  locale: 'zh' | 'en' | 'pt';
  station_display_name_pt: string;
  station_display_name_en: string | null;
  station_display_name_zh: string | null;
  table_id: string;
  display_name: string;
  guest_count?: number;
  order_time?: string;
  station_slip_options: {
    show_category_group: boolean;
  };
  /** Chinese bitmap TrueType size (px); agent default 24 when omitted. */
  lines: Array<{
    item_index: number;
    menu_item_id: string;
    qty: number;
    note?: string;
    item_code: string | null;
    item_name: string;
    /** Legacy fallback for older print agents. */
    display_name: string;
    /** Ordered dish names to print (pt → en → zh); no item_code. Agent prints one row each. */
    print_names: string[];
    emoji: string;
    category_group_sort: number;
    category_group_header: string;
  }>;
};

/**
 * Sole station_ticket insert. DB unique (restaurant, order, batch, station) is the
 * only dedupe guard — a concurrent or replayed enqueue of the same batch gets `duplicate`.
 */
export async function insertStationTicketJob(
  admin: SupabaseClient,
  restaurantId: string,
  payload: StationTicketJobPayload,
): Promise<{ ok: true; duplicate: boolean } | { ok: false; message: string }> {
  const { error } = await admin.from('print_jobs').insert({
    restaurant_id: restaurantId,
    type: 'station_ticket',
    payload,
    status: 'pending',
  });
  if (!error) return { ok: true, duplicate: false };
  if (error.code === '23505') return { ok: true, duplicate: true };
  return { ok: false, message: error.message };
}

/**
 * Batch station_ticket insert for fresh `prep:*` batches (one slip per table, unique batch_id).
 */
export async function insertStationTicketJobsBatch(
  admin: SupabaseClient,
  restaurantId: string,
  payloads: StationTicketJobPayload[],
): Promise<{ ok: true; inserted: number } | { ok: false; message: string }> {
  if (payloads.length === 0) return { ok: true, inserted: 0 };
  const rows = payloads.map((payload) => ({
    restaurant_id: restaurantId,
    type: 'station_ticket',
    payload,
    status: 'pending',
  }));
  const { error } = await admin.from('print_jobs').insert(rows);
  if (!error) return { ok: true, inserted: rows.length };
  return { ok: false, message: error.message };
}

export type RestaurantEnqueueRow = {
  id: string;
  name?: string | null;
  print_locale: string | null;
  /** `restaurants.timezone` — ticket order/print times. */
  timezone: string;
  /** When set (e.g. auto route), skips a redundant restaurants lookup. */
  print_agent_config?: unknown;
};

type OrderRowForGuestCount = {
  status: 'pending' | 'cooking' | 'done';
  items: OrderItem[];
  created_at: string;
  updated_at: string;
};

type GuestCountOrderInput = {
  status: string;
  items: OrderItem[] | null;
  session_id: string | null;
  table_id: string;
  created_at: string;
  updated_at: string;
};

/**
 * Resolve buffet guest count for a batch of station-ticket orders.
 * Orders that already carry `buffet_base` resolve in memory (0 DB queries);
 * remaining orders share one batched `table_sessions` + `orders` lookup.
 */
export async function resolveGuestCountsForStationTickets(
  admin: SupabaseClient,
  restaurantId: string,
  orders: GuestCountOrderInput[],
): Promise<number[]> {
  const counts = orders.map((order) =>
    guestCountFromTableOrders([
      {
        status: order.status as 'pending' | 'cooking' | 'done',
        items: (order.items || []) as OrderItem[],
        created_at: order.created_at,
        updated_at: order.updated_at,
      },
    ]),
  );

  const needIndices: number[] = [];
  for (let i = 0; i < counts.length; i += 1) {
    if (counts[i]! <= 0) needIndices.push(i);
  }
  if (needIndices.length === 0) return counts;

  const missingSessionTableIds = Array.from(
    new Set(
      needIndices
        .filter((i) => !orders[i]!.session_id)
        .map((i) => orders[i]!.table_id)
        .filter(Boolean),
    ),
  );

  const activeSessionByTable = new Map<string, string>();
  if (missingSessionTableIds.length > 0) {
    const { data: activeSessions } = await admin
      .from('table_sessions')
      .select('id, table_id')
      .eq('restaurant_id', restaurantId)
      .in('table_id', missingSessionTableIds)
      .in('status', ['open', 'billing']);

    for (const s of activeSessions || []) {
      const tableId = s.table_id as string | undefined;
      const sessionId = s.id as string | undefined;
      if (tableId && sessionId && !activeSessionByTable.has(tableId)) {
        activeSessionByTable.set(tableId, sessionId);
      }
    }
  }

  const sessionIdByIndex = new Map<number, string>();
  const uniqueSessionIds = new Set<string>();
  for (const i of needIndices) {
    const order = orders[i]!;
    const sid = order.session_id || activeSessionByTable.get(order.table_id) || null;
    if (sid) {
      sessionIdByIndex.set(i, sid);
      uniqueSessionIds.add(sid);
    }
  }
  if (uniqueSessionIds.size === 0) return counts;

  const { data: sessionOrderRows, error } = await admin
    .from('orders')
    .select('session_id, status, items, created_at, updated_at')
    .eq('restaurant_id', restaurantId)
    .in('session_id', Array.from(uniqueSessionIds));

  if (error) {
    throw new Error(error.message);
  }

  const rowsBySession = new Map<string, OrderRowForGuestCount[]>();
  for (const row of sessionOrderRows || []) {
    const sid = row.session_id as string | null;
    if (!sid) continue;
    const list = rowsBySession.get(sid) || [];
    list.push({
      status: row.status as 'pending' | 'cooking' | 'done',
      items: (row.items || []) as OrderItem[],
      created_at: row.created_at as string,
      updated_at: row.updated_at as string,
    });
    rowsBySession.set(sid, list);
  }

  for (const i of needIndices) {
    const sid = sessionIdByIndex.get(i);
    if (!sid) continue;
    const rows = rowsBySession.get(sid);
    if (rows && rows.length > 0) {
      counts[i] = guestCountFromTableOrders(rows);
    }
  }

  return counts;
}

export async function resolvePrintAgentConfig(
  admin: SupabaseClient,
  restaurant: RestaurantEnqueueRow,
): Promise<unknown> {
  if (restaurant.print_agent_config !== undefined) {
    return restaurant.print_agent_config;
  }
  const { data, error } = await admin
    .from('restaurants')
    .select('print_agent_config')
    .eq('id', restaurant.id)
    .maybeSingle();
  if (error) {
    throw new Error(error.message);
  }
  return data?.print_agent_config;
}

/** Enqueue station_ticket jobs for one order batch (called after guest/waiter submit). */
export async function enqueueStationTicketsForOrder(params: {
  admin: SupabaseClient;
  restaurant: RestaurantEnqueueRow;
  orderId: string;
  batchId: string;
}): Promise<
  | {
      ok: true;
      batch_id: string;
      inserted: number;
      skipped_duplicates: number;
      station_names: string[];
    }
  | { ok: false; status: number; code: string; message?: string }
> {
  const { admin, restaurant, orderId, batchId } = params;
  const restaurantId = restaurant.id;
  const locale = normalizePrintLocale(restaurant.print_locale);

  let printAgentConfig: unknown;
  try {
    printAgentConfig = await resolvePrintAgentConfig(admin, restaurant);
  } catch (e) {
    const message = e instanceof Error ? e.message : 'restaurant_lookup_failed';
    return { ok: false, status: 500, code: 'restaurant_lookup_failed', message };
  }

  const showCategoryGroup = isStationSlipShowCategoryGroupEnabled(printAgentConfig);

  const { data: order, error: oErr } = await admin
    .from('orders')
    .select('id, restaurant_id, table_id, display_name, status, items, session_id, created_at, updated_at')
    .eq('id', orderId)
    .maybeSingle();

  if (oErr || !order || order.restaurant_id !== restaurantId) {
    return { ok: false, status: 404, code: 'order_not_found' };
  }

  const items = (order.items || []) as OrderItem[];
  const orderStatus = order.status as 'pending' | 'cooking' | 'done';

  const kitchenLines: { idx: number; item: OrderItem; batch: string }[] = [];
  items.forEach((item, idx) => {
    if (!isMenuCatalogItem(item)) return;
    const st = normalizeOrderItemStatus(item, orderStatus);
    if (st === 'voided') return;
    if (!isUuid(item.id)) return;
    kitchenLines.push({ idx, item, batch: orderItemBatchKey(item) });
  });

  if (kitchenLines.length === 0) {
    return { ok: false, status: 400, code: 'no_printable_lines' };
  }

  const batchKnown = kitchenLines.some((l) => l.batch === batchId);
  if (!batchKnown) {
    return { ok: false, status: 400, code: 'unknown_batch' };
  }

  return enqueueStationTicketsForResolvedLines({
    admin,
    restaurantId,
    locale,
    timezone: restaurant.timezone,
    showCategoryGroup,
    orderId,
    batchId,
    tableId: order.table_id as string,
    displayName: (order.display_name as string) || '',
    orderTimeIso: stationTicketOrderTimeIso(
      items,
      batchId,
      (order.created_at as string) || new Date().toISOString(),
    ),
    kitchenLines: kitchenLines.filter((l) => l.batch === batchId),
    resolveGuestCount: async () => {
      const [guestCountResult] = await resolveGuestCountsForStationTickets(admin, restaurantId, [
        {
          status: order.status as string,
          items,
          session_id: order.session_id as string | null,
          table_id: order.table_id as string,
          created_at: order.created_at as string,
          updated_at: order.updated_at as string,
        },
      ]);
      return guestCountResult;
    },
  });
}

/**
 * Shared station-ticket router + print_jobs writer used by both dine-in orders
 * and decoupled online takeaway orders.
 */
async function enqueueStationTicketsForResolvedLines(params: {
  admin: SupabaseClient;
  restaurantId: string;
  locale: PrintLocale;
  timezone: string;
  showCategoryGroup: boolean;
  orderId: string;
  batchId: string;
  tableId: string;
  displayName: string;
  orderTimeIso: string;
  kitchenLines: { idx: number; item: OrderItem }[];
  resolveGuestCount?: () => Promise<number>;
}): Promise<
  | {
      ok: true;
      batch_id: string;
      inserted: number;
      skipped_duplicates: number;
      station_names: string[];
    }
  | { ok: false; status: number; code: string; message?: string }
> {
  const {
    admin,
    restaurantId,
    locale,
    timezone,
    showCategoryGroup,
    orderId,
    batchId,
    tableId,
    displayName,
    orderTimeIso,
    kitchenLines,
    resolveGuestCount,
  } = params;

  if (kitchenLines.length === 0) {
    return { ok: false, status: 400, code: 'no_printable_lines' };
  }

  const menuIds = Array.from(new Set(kitchenLines.map((l) => l.item.id)));

  let menuRows: unknown[] | null;
  let categoryList: Array<MenuCategoryForStationTicket & { print_station_id: string | null }>;
  let guestCount = 0;

  try {
    const [menuResult, categories, guestCountResult] = await Promise.all([
      admin
        .from('menu_items')
        .select('id, category_id, print_station_ids, item_code')
        .eq('restaurant_id', restaurantId)
        .in('id', menuIds),
      loadMenuCategoriesForEnqueue(restaurantId),
      resolveGuestCount ? resolveGuestCount() : Promise.resolve(0),
    ]);

    if (menuResult.error) {
      return {
        ok: false,
        status: 500,
        code: 'menu_lookup_failed',
        message: menuResult.error.message,
      };
    }

    menuRows = menuResult.data;
    categoryList = categories;
    guestCount = guestCountResult;
  } catch (e) {
    const message = e instanceof Error ? e.message : 'enqueue_lookup_failed';
    if (message.includes('session')) {
      return { ok: false, status: 500, code: 'session_orders_lookup_failed', message };
    }
    return { ok: false, status: 500, code: 'menu_lookup_failed', message };
  }

  type CategoryRow = MenuCategoryForStationTicket & { print_station_id: string | null };
  const categoryById = new Map(categoryList.map((c) => [c.id, c as CategoryRow]));

  const menuById = new Map<string, MenuItemForPrint>();
  for (const row of menuRows || []) {
    const r = row as MenuItemForPrint & { print_station_ids?: string[] | null };
    menuById.set(r.id, {
      id: r.id,
      category_id: r.category_id,
      item_code: r.item_code ?? null,
    });
  }

  function categoryGroupForMenuItem(menuItemId: string): {
    sort: number;
    header: string;
  } {
    const row = menuById.get(menuItemId);
    const topId = topLevelCategoryId(row?.category_id ?? null, categoryList);
    const top = topId ? categoryById.get(topId) : null;
    if (!top) {
      return { sort: 9999, header: '' };
    }
    return {
      sort: top.sort_order ?? 0,
      header: formatTopCategoryTicketHeader(top, locale),
    };
  }

  const resolveMap = new Map<string, string[]>();
  for (const row of menuRows || []) {
    const r = row as {
      id: string;
      category_id: string | null;
      print_station_ids: string[] | null;
    };
    resolveMap.set(
      r.id,
      resolveEffectivePrintStationIds(r.print_station_ids, r.category_id, categoryList),
    );
  }

  type Lined = (typeof kitchenLines)[number] & { station_id: string };
  const linesInBatch: Lined[] = [];
  for (const l of kitchenLines) {
    const stations = resolveMap.get(l.item.id) ?? [];
    for (const station_id of stations) {
      linesInBatch.push({ ...l, station_id });
    }
  }

  if (linesInBatch.length === 0) {
    return { ok: false, status: 400, code: 'no_station_bound_lines' };
  }

  const stationIds = Array.from(new Set(linesInBatch.map((l) => l.station_id)));
  const orderTime = formatStationTicketOrderTime(orderTimeIso, timezone);

  const { data: stations, error: sErr } = await admin
    .from('print_stations')
    .select('id, name_pt, name_en, name_zh, kitchen_enabled')
    .eq('restaurant_id', restaurantId)
    .in('id', stationIds);

  if (sErr || !stations?.length) {
    return { ok: false, status: 500, code: 'stations_lookup_failed', message: sErr?.message };
  }

  const stationById = new Map(stations.map((s) => [s.id, s as StationRow]));

  // Kitchen-enabled stations: no auto station_ticket on order; prep prints instead.
  const autoPrintLines = linesInBatch.filter((l) => {
    const st = stationById.get(l.station_id as string);
    return st && !st.kitchen_enabled;
  });
  if (autoPrintLines.length === 0) {
    return {
      ok: true,
      batch_id: batchId,
      inserted: 0,
      skipped_duplicates: 0,
      station_names: [],
    };
  }

  const autoStationIds = Array.from(
    new Set(autoPrintLines.map((l) => l.station_id as string)),
  );

  let inserted = 0;
  let skipped_duplicates = 0;
  const stationNames: string[] = [];

  for (const sid of autoStationIds) {
    const stMeta = stationById.get(sid);
    if (!stMeta) continue;

    const stationLines = autoPrintLines.filter((l) => l.station_id === sid);
    const payload: StationTicketJobPayload = {
      order_id: orderId,
      batch_id: batchId,
      print_station_id: sid,
      locale,
      station_display_name_pt: stMeta.name_pt,
      station_display_name_en: stMeta.name_en,
      station_display_name_zh: stMeta.name_zh,
      table_id: tableId,
      display_name: displayName,
      station_slip_options: { show_category_group: showCategoryGroup },
      ...(guestCount > 0 ? { guest_count: guestCount } : {}),
      ...(orderTime ? { order_time: orderTime } : {}),
      lines: stationLines.map((l) => {
        const group = categoryGroupForMenuItem(l.item.id);
        return {
          item_index: l.idx,
          menu_item_id: l.item.id,
          qty: l.item.qty,
          note: l.item.note,
          ...stationTicketLineNames(l.item, locale),
          emoji: l.item.emoji || '🍽️',
          category_group_sort: group.sort,
          category_group_header: showCategoryGroup ? group.header : '',
        };
      }),
    };

    const ins = await insertStationTicketJob(admin, restaurantId, payload);
    if (!ins.ok) {
      return { ok: false, status: 500, code: 'insert_failed', message: ins.message };
    }
    if (ins.duplicate) {
      skipped_duplicates += 1;
      continue;
    }
    inserted += 1;
    stationNames.push(stationLabelForLocale(stMeta, locale));
  }

  if (inserted === 0) {
    return {
      ok: false,
      status: 409,
      code: 'nothing_enqueued',
      message:
        skipped_duplicates > 0
          ? 'Station tickets for this batch were already enqueued.'
          : 'No station tickets to enqueue for this batch.',
    };
  }

  return {
    ok: true,
    batch_id: batchId,
    inserted,
    skipped_duplicates,
    station_names: stationNames,
  };
}

/**
 * Enqueue station tickets directly from an independent online takeaway order
 * (no `restaurant_tables` / `table_sessions` / `orders` row required).
 */
export async function enqueueStationTicketsForOnlineTakeaway(params: {
  admin: SupabaseClient;
  restaurant: RestaurantEnqueueRow;
  takeawayOrderId: string;
  batchId: string;
  displayName: string;
  orderTimeIso: string;
  items: OrderItem[];
}): Promise<
  | {
      ok: true;
      batch_id: string;
      inserted: number;
      skipped_duplicates: number;
      station_names: string[];
    }
  | { ok: false; status: number; code: string; message?: string }
> {
  const { admin, restaurant, takeawayOrderId, batchId, displayName, orderTimeIso, items } = params;
  const locale = normalizePrintLocale(restaurant.print_locale);

  let printAgentConfig: unknown;
  try {
    printAgentConfig = await resolvePrintAgentConfig(admin, restaurant);
  } catch (e) {
    const message = e instanceof Error ? e.message : 'restaurant_lookup_failed';
    return { ok: false, status: 500, code: 'restaurant_lookup_failed', message };
  }

  const showCategoryGroup = isStationSlipShowCategoryGroupEnabled(printAgentConfig);
  const kitchenLines = items
    .map((item, idx) => ({ idx, item }))
    .filter((l) => isMenuCatalogItem(l.item) && isUuid(l.item.id));

  return enqueueStationTicketsForResolvedLines({
    admin,
    restaurantId: restaurant.id,
    locale,
    timezone: restaurant.timezone,
    showCategoryGroup,
    orderId: takeawayOrderId,
    batchId,
    tableId: takeawayOrderId,
    displayName,
    orderTimeIso,
    kitchenLines,
  });
}
