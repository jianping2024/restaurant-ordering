import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchInPostgrestChunks } from '@/lib/waiter-board-active-orders';
import type { MenuItemBuffetPriceMap } from '@/lib/instore-takeaway';
import {
  coerceMenuBlockedAvailability,
  parseMenuBlockedAvailabilityBody,
  type MenuBlockedAvailabilityEntry,
  type MenuItemBuffetAvailabilityMap,
} from '@/lib/menu-time-slot';
import { parseTableIdParam } from '@/lib/restaurant-tables';

/** One `menu_item_buffet_prices` row as read by catalog / append / dashboard. */
export type MenuItemBuffetPriceRow = {
  menu_item_id: string;
  buffet_id: string;
  price: number | string;
  blocked_availability?: unknown;
};

/**
 * Dish form entry (`buffet_prices` in the dish body): price ≥ 0, one row per buffet,
 * plus optional `blocked_availability` (`null`/omitted = inherit dish default, `[]` = all served).
 */
export type MenuItemBuffetPriceInput = {
  buffet_id: string;
  price: number;
  blocked_availability: MenuBlockedAvailabilityEntry[] | null;
};

export type MenuItemBuffetConfigMaps = {
  prices: MenuItemBuffetPriceMap;
  availability: MenuItemBuffetAvailabilityMap;
};

function buildMenuItemBuffetConfigMaps(
  rows: readonly MenuItemBuffetPriceRow[],
): MenuItemBuffetConfigMaps {
  const prices: Record<string, Record<string, number>> = {};
  const availability: Record<string, Record<string, MenuBlockedAvailabilityEntry[] | null>> = {};
  for (const row of rows) {
    const price = Number(row.price);
    if (!Number.isFinite(price) || price < 0) continue;
    (prices[row.menu_item_id] ??= {})[row.buffet_id] = price;
    (availability[row.menu_item_id] ??= {})[row.buffet_id] =
      row.blocked_availability == null
        ? null
        : coerceMenuBlockedAvailability(row.blocked_availability);
  }
  return { prices, availability };
}

/**
 * Sole read of configured per-buffet dish prices + availability overrides.
 * Whole restaurant (catalog/dashboard) or one buffet for the given dishes (append / round line).
 * Throws on query error — callers fail the request.
 */
export async function loadMenuItemBuffetConfigMaps(
  admin: SupabaseClient,
  restaurantId: string,
  scope?: { buffetId: string; menuItemIds: readonly string[] },
): Promise<MenuItemBuffetConfigMaps> {
  if (scope && scope.menuItemIds.length === 0) return { prices: {}, availability: {} };
  let data: MenuItemBuffetPriceRow[] | null;
  let error: { message: string } | null;
  if (scope) {
    ({ data, error } = await fetchInPostgrestChunks<MenuItemBuffetPriceRow>(
      scope.menuItemIds,
      (chunk) =>
        admin
          .from('menu_item_buffet_prices')
          .select('menu_item_id, buffet_id, price, blocked_availability')
          .eq('restaurant_id', restaurantId)
          .eq('buffet_id', scope.buffetId)
          .in('menu_item_id', chunk),
    ));
  } else {
    const res = await admin
      .from('menu_item_buffet_prices')
      .select('menu_item_id, buffet_id, price, blocked_availability')
      .eq('restaurant_id', restaurantId);
    data = (res.data ?? []) as MenuItemBuffetPriceRow[];
    error = res.error;
  }
  if (error) throw new Error('menu_item_buffet_prices_query_failed');
  return buildMenuItemBuffetConfigMaps((data ?? []) as MenuItemBuffetPriceRow[]);
}

/**
 * Dish body `buffet_prices` (required — the save replaces the whole set): array of
 * `{ buffet_id, price, blocked_availability? }`, price a finite number ≥ 0 (rounded to cents),
 * no duplicate buffet. Missing / invalid → null (400).
 */
export function parseMenuItemBuffetPricesBody(
  raw: unknown,
  validSlotIds?: ReadonlySet<string>,
): MenuItemBuffetPriceInput[] | null {
  if (!Array.isArray(raw)) return null;
  const out: MenuItemBuffetPriceInput[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') return null;
    const row = entry as {
      buffet_id?: unknown;
      price?: unknown;
      blocked_availability?: unknown;
    };
    const buffetId = typeof row.buffet_id === 'string' ? parseTableIdParam(row.buffet_id) : null;
    if (!buffetId || seen.has(buffetId)) return null;
    if (typeof row.price !== 'number' || !Number.isFinite(row.price) || row.price < 0) return null;

    let blockedAvailability: MenuBlockedAvailabilityEntry[] | null = null;
    if (row.blocked_availability !== undefined && row.blocked_availability !== null) {
      const parsed = parseMenuBlockedAvailabilityBody(row.blocked_availability, validSlotIds);
      if (!parsed) return null;
      blockedAvailability = parsed;
    }

    seen.add(buffetId);
    out.push({
      buffet_id: buffetId,
      price: Math.round(row.price * 100) / 100,
      blocked_availability: blockedAvailability,
    });
  }
  return out;
}
