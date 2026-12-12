import type { SupabaseClient } from '@supabase/supabase-js';
import { coerceCartPrice, coerceCartQty } from '@/lib/cart-totals';
import { parseTableIdParam } from '@/lib/restaurant-tables';
import { menuItemsServedInSession } from '@/lib/menu-time-slot-server';
import {
  categoryCodePathFromLeaf,
  type MenuCategoryForPrint,
} from '@/lib/menu-print-label';
import {
  checkSushiLimitForCartLine,
  isLimitedSushiMenuItem,
  sessionGuestCountForLimits,
  sessionOrderedQtyForMenuItem,
  type SushiLimitError,
} from '@/lib/sushi-buffet-limits';
import type { BuffetServiceMode } from '@mesa/shared';
import { normalizeBuffetServiceMode } from '@mesa/shared';
import type { Order, OrderItem } from '@/types';
import { aggregateRoundLinesForAppend } from '@/lib/table-order-round/aggregate-lines';
import { currentTableBuffet } from '@/lib/buffet-order';
import { coerceMenuBlockedAvailability, type MenuBlockedAvailabilityEntry } from '@/lib/menu-time-slot';
import { loadMenuItemBuffetConfigMaps } from '@/lib/menu-item-buffet-prices';
import {
  isTakeawayPackagingItem,
  isDineInMenuItem,
  isTakeawayMenuItem,
  menuItemUnitPriceForChannel,
  normalizeOrderingChannel,
  type MenuItemBuffetPriceMap,
  type OrderingChannel,
} from '@/lib/instore-takeaway';
import {
  APPEND_CART_MAX_LINES,
  APPEND_CART_QTY_MAX,
  APPEND_CART_QTY_MIN,
  clampAppendCartNote,
} from '@/types';

export type ResolveAppendCartError =
  | 'invalid_items'
  | 'menu_item_not_found'
  | 'menu_item_unavailable'
  | 'menu_item_off_time_slot'
  | 'menu_item_is_packaging'
  | 'menu_item_not_takeaway'
  | 'menu_item_not_dine_in'
  | SushiLimitError;

export type ResolveAppendCartSuccess = {
  ok: true;
  items: OrderItem[];
  batchId: string;
  /** Table buffet the unit prices were computed for (null = none → original prices). */
  pricedBuffetId: string | null;
};

export type ResolveAppendCartFailure = {
  ok: false;
  error: ResolveAppendCartError;
};

export type ResolveAppendCartResult = ResolveAppendCartSuccess | ResolveAppendCartFailure;

export type MenuItemRow = {
  id: string;
  category_id: string | null;
  name_pt: string;
  name_en: string | null;
  name_zh: string | null;
  price: unknown;
  emoji: string | null;
  available: boolean;
  item_code: string | null;
  per_person_qty_limit: number | null;
  over_limit_unit_price: number | null;
  station_print_pt?: boolean | null;
  station_print_en?: boolean | null;
  station_print_zh?: boolean | null;
  blocked_availability: MenuBlockedAvailabilityEntry[];
  takeaway_role?: string | null;
  takeaway_price?: number | string | null;
};

export type ParsedAppendCartLine = {
  menuItemId: string;
  qty: number;
  note: string;
};

/** Same shape as MenuPage submit batches. */
export function generateAppendBatchId(nowMs = Date.now()): string {
  return `${nowMs}-${Math.random().toString(36).slice(2, 8)}`;
}

const FORBIDDEN_APPEND_LINE_KEYS = [
  'id',
  'name',
  'name_pt',
  'name_en',
  'name_zh',
  'price',
  'emoji',
  'batch_id',
  'added_at',
  'item_status',
  'kind',
  'buffet_id',
  'adult_count',
  'child_count',
  'adult_unit_price',
  'child_unit_price',
  'price_rule_id',
  'item_code',
  'category_code_path',
  'per_person_qty_limit',
  'over_limit_unit_price',
  'station_print_pt',
  'station_print_en',
  'station_print_zh',
] as const;

function parseMenuItemId(row: Record<string, unknown>): string | null {
  if (typeof row.menu_item_id !== 'string') return null;
  const t = row.menu_item_id.trim();
  if (t.toLowerCase().startsWith('buffet:')) return null;
  return parseTableIdParam(t);
}

function rowHasForbiddenClientFields(row: Record<string, unknown>): boolean {
  return FORBIDDEN_APPEND_LINE_KEYS.some((key) => key in row);
}

function rowLooksLikeBuffet(row: Record<string, unknown>): boolean {
  if (row.kind === 'buffet_base') return true;
  const v = row.menu_item_id;
  return typeof v === 'string' && v.trim().toLowerCase().startsWith('buffet:');
}

/** Keep PostgREST `.in('id', …)` query strings under gateway URI limits. */
const MENU_ITEM_ID_QUERY_CHUNK = 100;

function chunkIds(ids: string[], size: number): string[][] {
  if (ids.length === 0) return [];
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += size) {
    chunks.push(ids.slice(i, i + size));
  }
  return chunks;
}

export async function loadMenuItemsByIds(
  admin: SupabaseClient,
  restaurantId: string,
  ids: string[],
): Promise<MenuItemRow[]> {
  const uniqueIds = Array.from(new Set(ids));
  const rows: MenuItemRow[] = [];
  for (const chunk of chunkIds(uniqueIds, MENU_ITEM_ID_QUERY_CHUNK)) {
    const { data, error } = await admin
      .from('menu_items')
      .select(
        'id, category_id, name_pt, name_en, name_zh, price, emoji, available, item_code, per_person_qty_limit, over_limit_unit_price, station_print_pt, station_print_en, station_print_zh, blocked_availability, takeaway_role, takeaway_price',
      )
      .eq('restaurant_id', restaurantId)
      .in('id', chunk);
    if (error) {
      throw new Error('menu_items_query_failed');
    }
    for (const row of data || []) {
      rows.push(row as MenuItemRow);
    }
  }
  return rows;
}

/** Validate raw append `items`; collapse only identical (menu_item_id, note). */
export function parseAppendCartRawItems(
  raw: unknown,
): { ok: true; lines: ParsedAppendCartLine[] } | ResolveAppendCartFailure {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > APPEND_CART_MAX_LINES) {
    return { ok: false, error: 'invalid_items' };
  }

  const pending: Array<{ menu_item_id: string; qty: number; note: string }> = [];

  for (const row of raw) {
    if (!row || typeof row !== 'object') {
      return { ok: false, error: 'invalid_items' };
    }
    const r = row as Record<string, unknown>;
    if (rowHasForbiddenClientFields(r) || rowLooksLikeBuffet(r)) {
      return { ok: false, error: 'invalid_items' };
    }

    const menuItemId = parseMenuItemId(r);
    if (!menuItemId) {
      return { ok: false, error: 'invalid_items' };
    }

    const qty = coerceCartQty(r.qty);
    if (qty < APPEND_CART_QTY_MIN || qty > APPEND_CART_QTY_MAX) {
      return { ok: false, error: 'invalid_items' };
    }

    const note =
      typeof r.note === 'string' ? clampAppendCartNote(r.note.trim()) : '';
    pending.push({ menu_item_id: menuItemId, qty, note });
  }

  const aggregated = aggregateRoundLinesForAppend(pending);
  if (aggregated.length < 1) {
    return { ok: false, error: 'invalid_items' };
  }
  for (const line of aggregated) {
    if (line.qty > APPEND_CART_QTY_MAX) {
      return { ok: false, error: 'invalid_items' };
    }
  }

  return {
    ok: true,
    lines: aggregated.map((line) => ({
      menuItemId: line.menu_item_id,
      qty: line.qty,
      note: line.note,
    })),
  };
}

/** Walk parent chain from cart item categories only — not the full menu tree. */
async function loadCategoriesForLeafIds(
  admin: SupabaseClient,
  restaurantId: string,
  leafIds: Array<string | null>,
): Promise<MenuCategoryForPrint[]> {
  const byId = new Map<string, MenuCategoryForPrint>();
  let frontier = Array.from(new Set(leafIds.filter((id): id is string => !!id)));
  const seen = new Set<string>();

  while (frontier.length > 0) {
    const ids = frontier.filter((id) => !seen.has(id));
    if (ids.length === 0) break;
    for (const id of ids) seen.add(id);

    const { data, error } = await admin
      .from('menu_categories')
      .select('id, parent_id, item_code')
      .eq('restaurant_id', restaurantId)
      .in('id', ids);

    if (error) throw new Error('menu_categories_query_failed');

    const nextFrontier: string[] = [];
    for (const row of data || []) {
      const cat = row as MenuCategoryForPrint;
      byId.set(cat.id, cat);
      if (cat.parent_id && !seen.has(cat.parent_id)) {
        nextFrontier.push(cat.parent_id);
      }
    }
    frontier = nextFrontier;
  }

  return Array.from(byId.values());
}

function menuRowToOrderItem(
  menu: MenuItemRow,
  qty: number,
  note: string,
  batchId: string,
  addedAt: string,
  categories: MenuCategoryForPrint[],
  /** Sushi mode only: freeze the free-allowance rule so billing needs no menu lookup. */
  limitRule: { per_person_qty_limit: number; over_limit_unit_price: number } | null,
  unitPrice: number,
): OrderItem {
  const name_pt = (menu.name_pt || '').trim() || '—';
  return {
    id: menu.id,
    name: name_pt,
    name_pt,
    name_en: menu.name_en ?? undefined,
    name_zh: menu.name_zh ?? undefined,
    qty,
    note,
    price: unitPrice,
    emoji: typeof menu.emoji === 'string' && menu.emoji ? menu.emoji.slice(0, 8) : '🍽️',
    item_code: menu.item_code?.trim() || null,
    category_code_path: categoryCodePathFromLeaf(menu.category_id, categories),
    station_print_pt: menu.station_print_pt !== false,
    station_print_en: menu.station_print_en === true,
    station_print_zh: menu.station_print_zh === true,
    item_status: 'pending',
    batch_id: batchId,
    added_at: addedAt,
    ...(limitRule ?? {}),
  };
}

/** Sole dish-line price fields on a table: unit price + sushi free-allowance snapshot. */
export type MenuLinePriceFields = {
  unitPrice: number;
  /** Fields the sushi limit check reads (price = this table's unit price). */
  limitFields: { per_person_qty_limit: number | null; over_limit_unit_price: number | null; price: number };
  /** Frozen on the order line in sushi mode when the dish is free-limited at this price. */
  limitRule: { per_person_qty_limit: number; over_limit_unit_price: number } | null;
};

/**
 * Sole price-field builder for a dish line (append writes + buffet-switch repricing):
 * `menuItemUnitPriceForChannel` for the table's buffet, then the sushi allowance rule.
 */
export function resolveMenuLinePriceFields(params: {
  menu: Pick<
    MenuItemRow,
    'id' | 'price' | 'takeaway_role' | 'takeaway_price' | 'per_person_qty_limit' | 'over_limit_unit_price'
  >;
  channel: OrderingChannel;
  buffetId: string | null;
  buffetPrices: MenuItemBuffetPriceMap;
  serviceMode: BuffetServiceMode;
}): MenuLinePriceFields {
  const { menu } = params;
  const unitPrice = coerceCartPrice(
    menuItemUnitPriceForChannel({
      item: {
        id: menu.id,
        price: coerceCartPrice(menu.price),
        takeaway_role: menu.takeaway_role,
        takeaway_price: menu.takeaway_price,
      },
      channel: params.channel,
      buffetId: params.buffetId,
      buffetPrices: params.buffetPrices,
    }),
  );
  const limitFields = {
    per_person_qty_limit: menu.per_person_qty_limit,
    over_limit_unit_price:
      menu.over_limit_unit_price == null ? null : coerceCartPrice(menu.over_limit_unit_price),
    price: unitPrice,
  };
  const limitRule = isLimitedSushiMenuItem(params.serviceMode, limitFields)
    ? {
        per_person_qty_limit: limitFields.per_person_qty_limit as number,
        over_limit_unit_price: limitFields.over_limit_unit_price as number,
      }
    : null;
  return { unitPrice, limitFields, limitRule };
}

/**
 * Resolve trusted append cart lines to {@link OrderItem} rows using menu DB prices.
 * In sushi mode, applies per-person free allowance and staff overage pricing.
 */
export async function resolveAppendCartItems(params: {
  admin: SupabaseClient;
  restaurantId: string;
  rawItems: unknown;
  /** Session the lines go into — its `opened_at` fixes the menu time slot. */
  sessionOpenedAt: string;
  batchId?: string;
  addedAt?: string;
  /** When omitted, limits are not applied (classic behavior). */
  buffetServiceMode?: BuffetServiceMode | string | null;
  staffAssisted?: boolean;
  /** Session orders — fix the table's current buffet (dish prices) and sushi allowance. */
  sessionOrders: Array<Pick<Order, 'items' | 'status'>>;
  /** Session stamp; default dine_in. */
  orderingChannel?: OrderingChannel | string | null;
}): Promise<ResolveAppendCartResult> {
  const parsed = parseAppendCartRawItems(params.rawItems);
  if (!parsed.ok) return parsed;

  const channel = normalizeOrderingChannel(params.orderingChannel);
  const { lines } = parsed;
  const ids = lines.map((l) => l.menuItemId);
  const data = await loadMenuItemsByIds(params.admin, params.restaurantId, ids);

  const leafIds = data.map((row) => row.category_id);
  const pricedBuffetId = currentTableBuffet(params.sessionOrders)?.buffetId ?? null;
  const [categories, buffetConfig] = await Promise.all([
    loadCategoriesForLeafIds(params.admin, params.restaurantId, leafIds),
    pricedBuffetId && channel === 'dine_in'
      ? loadMenuItemBuffetConfigMaps(params.admin, params.restaurantId, {
          buffetId: pricedBuffetId,
          menuItemIds: ids,
        })
      : Promise.resolve({ prices: {}, availability: {} }),
  ]);
  const buffetPrices = buffetConfig.prices;
  const buffetAvailability = buffetConfig.availability;
  const byId = new Map<string, MenuItemRow>();
  for (const row of data) {
    byId.set(row.id, row);
  }

  const batchId = params.batchId ?? generateAppendBatchId();
  const addedAt = params.addedAt ?? new Date().toISOString();
  const serviceMode = normalizeBuffetServiceMode(params.buffetServiceMode);
  const sessionOrders = params.sessionOrders;
  const guestCount = sessionGuestCountForLimits(sessionOrders);
  const staffAssisted = params.staffAssisted === true;
  const items: OrderItem[] = [];
  const batchQtyByItem = new Map<string, number>();

  for (const line of lines) {
    const menu = byId.get(line.menuItemId);
    if (!menu) {
      return { ok: false, error: 'menu_item_not_found' };
    }
    if (!menu.available) {
      return { ok: false, error: 'menu_item_unavailable' };
    }
    if (isTakeawayPackagingItem(menu)) {
      return { ok: false, error: 'menu_item_is_packaging' };
    }
    if (channel === 'takeaway' && !isTakeawayMenuItem(menu)) {
      return { ok: false, error: 'menu_item_not_takeaway' };
    }
    if (channel === 'dine_in' && !isDineInMenuItem(menu)) {
      return { ok: false, error: 'menu_item_not_dine_in' };
    }

    const { unitPrice, limitFields, limitRule } = resolveMenuLinePriceFields({
      menu,
      channel,
      buffetId: pricedBuffetId,
      buffetPrices,
      serviceMode,
    });
    const alreadyInBatch = batchQtyByItem.get(line.menuItemId) ?? 0;
    const checked = checkSushiLimitForCartLine({
      serviceMode,
      staffAssisted,
      guestCount,
      alreadyOrdered:
        sessionOrderedQtyForMenuItem(sessionOrders, line.menuItemId) + alreadyInBatch,
      requestQty: line.qty,
      item: limitFields,
    });
    if (!checked.ok) {
      return { ok: false, error: checked.error };
    }

    items.push(
      menuRowToOrderItem(
        menu,
        line.qty,
        line.note,
        batchId,
        addedAt,
        categories,
        limitRule,
        unitPrice,
      ),
    );
    batchQtyByItem.set(line.menuItemId, alreadyInBatch + line.qty);
  }

  const served = await menuItemsServedInSession({
    admin: params.admin,
    restaurantId: params.restaurantId,
    sessionOpenedAt: params.sessionOpenedAt,
    orderingChannel: channel,
    buffetId: pricedBuffetId,
    buffetAvailability,
    items: data.map((row) => ({
      id: row.id,
      blocked_availability: coerceMenuBlockedAvailability(row.blocked_availability),
    })),
  });
  if (!served) {
    return { ok: false, error: 'menu_item_off_time_slot' };
  }

  return { ok: true, items, batchId, pricedBuffetId };
}
