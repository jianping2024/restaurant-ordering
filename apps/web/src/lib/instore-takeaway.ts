/**
 * In-store takeaway ordering — sole channel + sales-role helpers.
 * Product: docs/instore-takeaway.zh.md
 */

export const TAKEAWAY_ROLES = ['none', 'sellable', 'takeaway_only', 'packaging'] as const;
export type TakeawayRole = (typeof TAKEAWAY_ROLES)[number];

export const ORDERING_CHANNELS = ['dine_in', 'takeaway'] as const;
export type OrderingChannel = (typeof ORDERING_CHANNELS)[number];

/** Editor chips: 堂食/外卖 multi-select, mutually exclusive with packaging. */
export type MenuSalesChannelSelection = {
  dineIn: boolean;
  takeaway: boolean;
  packaging: boolean;
};

export function normalizeTakeawayRole(raw: unknown): TakeawayRole {
  if (
    raw === 'sellable' ||
    raw === 'packaging' ||
    raw === 'none' ||
    raw === 'takeaway_only'
  ) {
    return raw;
  }
  return 'none';
}

export function normalizeOrderingChannel(raw: unknown): OrderingChannel {
  return raw === 'takeaway' ? 'takeaway' : 'dine_in';
}

/** Map DB role → editor chips (empty channels never returned; packaging clears both). */
export function salesChannelsFromTakeawayRole(
  role: TakeawayRole | string | null | undefined,
): MenuSalesChannelSelection {
  const r = normalizeTakeawayRole(role);
  if (r === 'packaging') return { dineIn: false, takeaway: false, packaging: true };
  if (r === 'sellable') return { dineIn: true, takeaway: true, packaging: false };
  if (r === 'takeaway_only') return { dineIn: false, takeaway: true, packaging: false };
  return { dineIn: true, takeaway: false, packaging: false };
}

/**
 * Map editor chips → DB role.
 * Packaging wins; if neither channel nor packaging → default 堂食 (`none`).
 */
export function takeawayRoleFromSalesChannels(
  sel: Pick<MenuSalesChannelSelection, 'dineIn' | 'takeaway' | 'packaging'>,
): TakeawayRole {
  if (sel.packaging) return 'packaging';
  if (sel.dineIn && sel.takeaway) return 'sellable';
  if (sel.takeaway) return 'takeaway_only';
  return 'none';
}

/** Takeaway unit price required when the dish is on the takeaway menu. */
export function takeawayRoleNeedsTakeawayPrice(role: TakeawayRole): boolean {
  return role === 'sellable' || role === 'takeaway_only';
}

export type ResolveTableOrderingChannelInput = {
  /** restaurants.feature_flags.takeaway_ordering */
  takeawayOrderingEnabled: boolean;
  /** Table belongs to the restaurant's is_takeaway group. */
  tableInTakeawayGroup: boolean;
  /** When set, always wins (session stamp). */
  sessionChannel?: OrderingChannel | string | null;
};

/**
 * Sole channel judge: session stamp if present; else flag∧group (browse / open stamp).
 * Flag off → always dine_in for no-session / new open.
 */
export function resolveTableOrderingChannel(
  input: ResolveTableOrderingChannelInput,
): OrderingChannel {
  if (input.sessionChannel != null && String(input.sessionChannel).length > 0) {
    return normalizeOrderingChannel(input.sessionChannel);
  }
  if (input.takeawayOrderingEnabled && input.tableInTakeawayGroup) {
    return 'takeaway';
  }
  return 'dine_in';
}

export type MenuItemTakeawayFields = {
  takeaway_role?: TakeawayRole | string | null;
  takeaway_price?: number | string | null;
  price: number;
  available?: boolean;
};

/** Packaging never appears on any ordering menu. */
export function isTakeawayPackagingItem(
  item: Pick<MenuItemTakeawayFields, 'takeaway_role'>,
): boolean {
  return normalizeTakeawayRole(item.takeaway_role) === 'packaging';
}

/** On takeaway ordering menu (`sellable` or `takeaway_only`). */
export function isTakeawayMenuItem(
  item: Pick<MenuItemTakeawayFields, 'takeaway_role'>,
): boolean {
  const role = normalizeTakeawayRole(item.takeaway_role);
  return role === 'sellable' || role === 'takeaway_only';
}

/** On dine-in ordering menu (`none` or `sellable`). Takeaway-only stays hidden. */
export function isDineInMenuItem(
  item: Pick<MenuItemTakeawayFields, 'takeaway_role'>,
): boolean {
  const role = normalizeTakeawayRole(item.takeaway_role);
  return role === 'none' || role === 'sellable';
}

/** Catalog visibility for a channel (after time-slot filter). */
export function menuItemVisibleForOrderingChannel(
  item: MenuItemTakeawayFields,
  channel: OrderingChannel,
): boolean {
  if (isTakeawayPackagingItem(item)) return false;
  if (channel === 'takeaway') return isTakeawayMenuItem(item);
  return isDineInMenuItem(item);
}

/** Dish id → buffet id → configured dine-in unit price (`menu_item_buffet_prices`). */
export type MenuItemBuffetPriceMap = Readonly<Record<string, Readonly<Record<string, number>>>>;

/** Everything the unit price depends on besides the dish row; new conditions add a field here. */
export type MenuItemPricingContext = {
  channel: OrderingChannel;
  /** The table's current buffet (`currentTableBuffet` / `table_session_current_buffet_id`); null = none. */
  buffetId: string | null;
  buffetPrices: MenuItemBuffetPriceMap;
};

export type MenuItemPricedFields = MenuItemTakeawayFields & { id: string };

/** Sole「该菜配了该套餐价」: a `menu_item_buffet_prices` row (0 included) for dish × buffet. */
function menuItemBuffetConfiguredPrice(
  itemId: string,
  buffetId: string,
  buffetPrices: MenuItemBuffetPriceMap,
): number | null {
  const configured = buffetPrices[itemId]?.[buffetId];
  return typeof configured === 'number' && Number.isFinite(configured) && configured >= 0
    ? configured
    : null;
}

/**
 * Sole unit price for one dish on a table (catalog display, cart, append writes, sushi
 * free/paid split):
 * - takeaway: takeaway price when the dish sells takeaway with a price >= 0, else original;
 *   buffet config is never read;
 * - dine-in: the current buffet's configured price for this dish when set, else original.
 */
export function menuItemUnitPriceForChannel(
  params: MenuItemPricingContext & { item: MenuItemPricedFields },
): number {
  const { item, channel, buffetId, buffetPrices } = params;
  if (channel === 'takeaway') {
    if (isTakeawayMenuItem(item) && item.takeaway_price != null && item.takeaway_price !== '') {
      const p = Number(item.takeaway_price);
      if (Number.isFinite(p) && p >= 0) return p;
    }
    return Number(item.price) || 0;
  }
  if (buffetId) {
    const configured = menuItemBuffetConfiguredPrice(item.id, buffetId, buffetPrices);
    if (configured !== null) return configured;
  }
  return Number(item.price) || 0;
}

/**
 * Sole guest buffet narrowing (QR menu only; staff-assisted never calls it; no server gate).
 * `items` must already be channel + time-slot filtered — this never re-checks those.
 * Dine-in table with a buffet: when ≥1 available dish has that buffet's configured price,
 * only configured dishes stay (the rest, drinks/desserts included, are hidden); when none
 * does, every dish stays. Takeaway / no buffet → unchanged.
 */
export function narrowMenuItemsToTableBuffet<T extends MenuItemPricedFields & { available: boolean }>(
  items: readonly T[],
  pricing: MenuItemPricingContext,
): readonly T[] {
  const { channel, buffetId, buffetPrices } = pricing;
  if (channel === 'takeaway' || !buffetId) return items;
  const configured = items.filter(
    (item) => menuItemBuffetConfiguredPrice(item.id, buffetId, buffetPrices) !== null,
  );
  return configured.some((item) => item.available) ? configured : items;
}

declare const tablePricedBrand: unique symbol;

/** A dish row whose `price` already is this table's unit price (via {@link menuItemWithChannelDisplayPrice}). */
export type TablePriced<T> = T & { readonly [tablePricedBrand]: true };

/** Sole catalog/cart display row: same unit price as append for that table. */
export function menuItemWithChannelDisplayPrice<T extends MenuItemPricedFields>(
  item: T,
  pricing: MenuItemPricingContext,
): TablePriced<T> {
  return {
    ...item,
    price: menuItemUnitPriceForChannel({ ...pricing, item }),
  } as TablePriced<T>;
}

export function filterMenuItemsForOrderingChannel<T extends MenuItemTakeawayFields>(
  items: readonly T[],
  channel: OrderingChannel,
): T[] {
  return items.filter((item) => menuItemVisibleForOrderingChannel(item, channel));
}
