import { randomUUID } from 'crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { OrderItem } from '@/types';
import { isBuffetBaseItem } from '@/lib/order-items';
import { normalizeOrderItemStatus } from '@/lib/order-status';
import { resolveEffectivePrintStationIds } from '@/lib/print-station-resolve';
import { normalizePrintLocale } from '@/lib/i18n';
import {
  formatTopCategoryTicketHeader,
  stationTicketLineNames,
  topLevelCategoryId,
  type MenuCategoryForStationTicket,
  type MenuItemForPrint,
} from '@/lib/menu-print-label';
import {
  isStationSlipShowCategoryGroupEnabled,
} from '@/lib/print-agent-config';
import {
  earliestOrderItemAddedAtIso,
  formatStationTicketOrderTime,
} from '@/lib/table-guest-count';
import {
  insertStationTicketJobsBatch,
  resolveGuestCountsForStationTickets,
  stationLabelForLocale,
  type RestaurantEnqueueRow,
  type StationRow,
  type StationTicketJobPayload,
} from '@/lib/station-ticket-enqueue';
import { parseTableIdParam } from '@/lib/restaurant-tables';

export type PrepSelection = {
  orderId: string;
  itemIndex: number;
};

export type PrepEnqueueOrderRow = {
  id: string;
  restaurant_id: string;
  table_id: string;
  display_name: string | null;
  status: string;
  items: OrderItem[] | null;
  session_id: string | null;
  created_at: string;
  updated_at: string;
};

export type PrepEnqueueMenuRow = MenuItemForPrint & {
  print_station_ids?: string[] | null;
};

export type PrepEnqueueCategoryRow = MenuCategoryForStationTicket & {
  print_station_id: string | null;
};

export type PrepEnqueuePreloaded = {
  station: StationRow;
  orders: PrepEnqueueOrderRow[];
  menuRows: PrepEnqueueMenuRow[];
  categories: PrepEnqueueCategoryRow[];
};

type PrepLine = {
  order: PrepEnqueueOrderRow;
  itemIndex: number;
  item: OrderItem;
};

/**
 * Enqueue station_ticket jobs for chef prep / remake:
 * only selected lines, grouped by table_id (one slip per table).
 * Consumes preloaded station/orders/menu/categories from `loadKitchenStationActionContext`.
 */
export async function enqueueStationTicketsForPrepSelection(params: {
  admin: SupabaseClient;
  restaurant: RestaurantEnqueueRow;
  printStationId: string;
  selections: PrepSelection[];
  preloaded: PrepEnqueuePreloaded;
}): Promise<
  | {
      ok: true;
      batch_id: string;
      inserted: number;
      station_names: string[];
    }
  | { ok: false; status: number; code: string; message?: string }
> {
  const { admin, restaurant, selections, preloaded } = params;
  const restaurantId = restaurant.id;
  const locale = normalizePrintLocale(restaurant.print_locale);
  const printStationId = parseTableIdParam(params.printStationId);
  if (!printStationId) {
    return { ok: false, status: 400, code: 'invalid_print_station_id' };
  }

  if (!Array.isArray(selections) || selections.length === 0) {
    return { ok: false, status: 400, code: 'selections_required' };
  }

  const seen = new Set<string>();
  const normalized: PrepSelection[] = [];
  for (const sel of selections) {
    const key = `${sel.orderId}:${sel.itemIndex}`;
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push(sel);
  }

  const stMeta = preloaded.station;
  const orderById = new Map(preloaded.orders.map((row) => [row.id, row]));

  const prepLines: PrepLine[] = [];
  for (const sel of normalized) {
    const order = orderById.get(sel.orderId);
    if (!order) {
      return { ok: false, status: 404, code: 'order_not_found' };
    }
    const items = (order.items || []) as OrderItem[];
    const item = items[sel.itemIndex];
    if (!item) {
      return { ok: false, status: 400, code: 'item_index_out_of_range' };
    }
    if (isBuffetBaseItem(item)) {
      return { ok: false, status: 400, code: 'buffet_base_not_printable' };
    }
    const orderStatus = order.status as 'pending' | 'cooking' | 'done';
    if (normalizeOrderItemStatus(item, orderStatus) === 'voided') {
      return { ok: false, status: 400, code: 'item_voided' };
    }
    prepLines.push({ order, itemIndex: sel.itemIndex, item });
  }

  const menuIds = Array.from(new Set(prepLines.map((l) => l.item.id).filter(Boolean)));
  if (menuIds.length === 0) {
    return { ok: false, status: 400, code: 'no_printable_lines' };
  }
  const neededMenuIds = new Set(menuIds);
  const showCategoryGroup = isStationSlipShowCategoryGroupEnabled(restaurant.print_agent_config);
  const categoryList = preloaded.categories;

  const categoryById = new Map(categoryList.map((c) => [c.id, c]));
  const menuById = new Map<string, MenuItemForPrint>();
  const resolveMap = new Map<string, string[]>();

  for (const row of preloaded.menuRows) {
    if (!neededMenuIds.has(row.id)) continue;
    menuById.set(row.id, {
      id: row.id,
      category_id: row.category_id,
      item_code: row.item_code ?? null,
    });
    resolveMap.set(
      row.id,
      resolveEffectivePrintStationIds(row.print_station_ids, row.category_id, categoryList),
    );
  }

  for (const line of prepLines) {
    const eff = resolveMap.get(line.item.id) ?? [];
    if (!eff.includes(printStationId)) {
      return { ok: false, status: 400, code: 'station_mismatch' };
    }
  }

  function categoryGroupForMenuItem(menuItemId: string): { sort: number; header: string } {
    const row = menuById.get(menuItemId);
    const topId = topLevelCategoryId(row?.category_id ?? null, categoryList);
    const top = topId ? categoryById.get(topId) : null;
    if (!top) return { sort: 9999, header: '' };
    return {
      sort: top.sort_order ?? 0,
      header: formatTopCategoryTicketHeader(top, locale),
    };
  }

  const byTable = new Map<string, PrepLine[]>();
  for (const line of prepLines) {
    const tableId = line.order.table_id;
    const list = byTable.get(tableId) || [];
    list.push(line);
    byTable.set(tableId, list);
  }

  const tableEntries = Array.from(byTable.entries());
  let guestCounts: number[];
  try {
    guestCounts = await resolveGuestCountsForStationTickets(
      admin,
      restaurantId,
      tableEntries.map(([, tableLines]) => {
        const primary = tableLines[0]!.order;
        return {
          status: primary.status,
          items: primary.items,
          session_id: primary.session_id,
          table_id: primary.table_id,
          created_at: primary.created_at,
          updated_at: primary.updated_at,
        };
      }),
    );
  } catch (e) {
    const message = e instanceof Error ? e.message : 'guest_count_failed';
    return { ok: false, status: 500, code: 'session_orders_lookup_failed', message };
  }

  const batchId = `prep:${randomUUID()}`;
  const nowIso = new Date().toISOString();
  const payloads: StationTicketJobPayload[] = tableEntries.map(([, tableLines], idx) => {
    const primary = tableLines[0]!.order;
    const guestCount = guestCounts[idx] ?? 0;
    const orderFallback = primary.created_at || nowIso;
    const orderTime = formatStationTicketOrderTime(
      earliestOrderItemAddedAtIso(
        tableLines.map((l) => l.item),
        orderFallback,
      ),
      restaurant.timezone,
    );

    return {
      order_id: primary.id,
      batch_id: batchId,
      print_station_id: printStationId,
      locale,
      station_display_name_pt: stMeta.name_pt,
      station_display_name_en: stMeta.name_en,
      station_display_name_zh: stMeta.name_zh,
      table_id: primary.table_id,
      display_name: primary.display_name || '',
      station_slip_options: { show_category_group: showCategoryGroup },
      ...(guestCount > 0 ? { guest_count: guestCount } : {}),
      ...(orderTime ? { order_time: orderTime } : {}),
      lines: tableLines.map((l: PrepLine) => {
        const group = categoryGroupForMenuItem(l.item.id);
        return {
          item_index: l.itemIndex,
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
  });

  const ins = await insertStationTicketJobsBatch(admin, restaurantId, payloads);
  if (!ins.ok) {
    return { ok: false, status: 500, code: 'insert_failed', message: ins.message };
  }

  const stationNames = ins.inserted > 0 ? [stationLabelForLocale(stMeta, locale)] : [];

  return {
    ok: true,
    batch_id: batchId,
    inserted: ins.inserted,
    station_names: stationNames,
  };
}
