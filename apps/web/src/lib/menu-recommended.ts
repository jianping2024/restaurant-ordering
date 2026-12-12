import { coerceCartQty } from '@/lib/cart-totals';
import {
  filterMenuItemsByDietaryPrefs,
  type CustomerMenuDietaryFilterPrefs,
} from '@/lib/customer-menu-dietary-filter';
import {
  filterMenuItemsForOrderingChannel,
  narrowMenuItemsToTableBuffet,
  type MenuItemBuffetPriceMap,
  type TablePriced,
} from '@/lib/instore-takeaway';
import {
  isMenuItemServedInAvailability,
  type MenuAvailabilityContext,
  type MenuItemBuffetAvailabilityMap,
} from '@/lib/menu-time-slot';
import type { MenuCategory, MenuItem } from '@/types';
import { parseTableIdParam } from '@/lib/restaurant-tables';

/** Product cap for the curated recommended list (dashboard write + picker). */
export const MENU_RECOMMENDED_ITEMS_MAX = 12;

/**
 * Sole POST body for adding recommended dishes: unique UUID array, first-seen order.
 * Returns null when the payload is missing, empty, or not all UUIDs.
 */
export function parseRecommendedMenuItemIds(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const value of raw) {
    const id = parseTableIdParam(value);
    if (!id) return null;
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
  }
  return ids.length > 0 ? ids : null;
}

export type CustomerMenuCatalogView = {
  realTopCategories: MenuCategory[];
  recommendedItems: MenuItem[];
  currentTopId: string;
  subCategories: MenuCategory[];
  currentSubpath: string;
  currentItems: MenuItem[];
  /**
   * Channel + time-slot (+ guest buffet narrowing, + dietary prefs) filtered dishes
   * (display prices). Guest dish search
   * reads available rows that also appear in `topCategoryIdByItemId`.
   */
  servedItems: MenuItem[];
  /** Served dish id → nav top category id (rail cart-qty badge). */
  topCategoryIdByItemId: ReadonlyMap<string, string>;
  /** Dishes hidden only by guest buffet narrowing (cart drops these lines). */
  buffetHiddenItemIds: ReadonlySet<string>;
};

function collectDescendantIds(
  rootId: string,
  childrenByParent: Map<string, string[]>,
): Set<string> {
  const ids = new Set<string>();
  const walk = (id: string) => {
    const children = childrenByParent.get(id) || [];
    children.forEach((childId) => {
      if (ids.has(childId)) return;
      ids.add(childId);
      walk(childId);
    });
  };
  walk(rootId);
  return ids;
}

/** Available recommended dishes in dashboard-curated order. */
export function visibleRecommendedMenuItems(
  menuItems: readonly MenuItem[],
  recommendedItemIds: readonly string[],
): MenuItem[] {
  const byId = new Map(menuItems.map((item) => [item.id, item]));
  const out: MenuItem[] = [];
  for (const id of recommendedItemIds) {
    const item = byId.get(id);
    if (item?.available) out.push(item);
  }
  return out;
}

function itemsForCategoryScope(params: {
  menuItems: readonly MenuItem[];
  childrenByParent: Map<string, string[]>;
  currentTop: string;
  currentSubpath: string;
}): MenuItem[] {
  const { menuItems, childrenByParent, currentTop, currentSubpath } = params;
  return menuItems.filter((item) => {
    if (!currentTop) return true;
    if (!item.category_id) return false;
    if (currentSubpath) {
      if (item.category_id === currentSubpath) return true;
      return collectDescendantIds(currentSubpath, childrenByParent).has(item.category_id);
    }
    if (item.category_id === currentTop) return true;
    return collectDescendantIds(currentTop, childrenByParent).has(item.category_id);
  });
}

/**
 * Sole customer menu category + item selection (classic + sushi).
 * Recommended dishes are a content rail, not a category.
 * After channel + time-slot filters, a category appears in nav only when it still has
 * at least one dish in `servedItems` (empty shells / channel-emptied / slot-emptied hidden).
 * Guest QR table buffet narrowing (`narrowMenuItemsToTableBuffet`) mounts here only, right after
 * channel + time slot — list / recommended / nav / search all follow `servedItems`.
 */
export function resolveCustomerMenuCatalogView(params: {
  menuCategories: readonly MenuCategory[];
  /** Already priced for this table (`menuItemWithChannelDisplayPrice`) — the view never re-prices. */
  menuItems: readonly TablePriced<MenuItem>[];
  recommendedItemIds: readonly string[];
  menuAvailability: MenuAvailabilityContext | null;
  buffetAvailability?: MenuItemBuffetAvailabilityMap;
  activeTopId: string;
  activeSubpath: string;
  /** dine_in | takeaway — packaging never; dine_in = none|sellable; takeaway = sellable|takeaway_only. */
  orderingChannel?: 'dine_in' | 'takeaway';
  /**
   * The table's buffet + price config. Staff-assisted ordering and the storefront preview
   * never narrow (`staffAssisted: true` / null), but still honor per-buffet availability.
   */
  tableBuffet: {
    buffetId: string | null;
    buffetPrices: MenuItemBuffetPriceMap;
    staffAssisted: boolean;
  } | null;
  /** Sushi guest dietary filter — applied after narrowing so it never flips the narrowing. */
  dietaryPrefs?: CustomerMenuDietaryFilterPrefs;
}): CustomerMenuCatalogView {
  const channel = params.orderingChannel ?? 'dine_in';
  const channelItems = filterMenuItemsForOrderingChannel(params.menuItems, channel);
  const slotItems = channelItems.filter((item) =>
    isMenuItemServedInAvailability({
      item,
      availability: params.menuAvailability,
      orderingChannel: channel,
      buffetId: params.tableBuffet?.buffetId ?? null,
      buffetAvailability: params.buffetAvailability,
    }),
  );
  const tableBuffet = params.tableBuffet;
  const narrowedItems =
    tableBuffet && !tableBuffet.staffAssisted
      ? narrowMenuItemsToTableBuffet(slotItems, {
          channel,
          buffetId: tableBuffet.buffetId,
          buffetPrices: tableBuffet.buffetPrices,
        })
      : slotItems;
  const narrowedIds = new Set(narrowedItems.map((item) => item.id));
  const buffetHiddenItemIds = new Set(
    slotItems.filter((item) => !narrowedIds.has(item.id)).map((item) => item.id),
  );
  const servedItems = params.dietaryPrefs
    ? filterMenuItemsByDietaryPrefs(narrowedItems, params.dietaryPrefs)
    : [...narrowedItems];

  const childrenByParent = new Map<string, string[]>();
  params.menuCategories
    .filter((c) => c.active && c.parent_id)
    .forEach((category) => {
      const parentId = category.parent_id as string;
      const list = childrenByParent.get(parentId) || [];
      list.push(category.id);
      childrenByParent.set(parentId, list);
    });

  const hasServedItemsIn = (categoryId: string) =>
    itemsForCategoryScope({
      menuItems: servedItems,
      childrenByParent,
      currentTop: categoryId,
      currentSubpath: '',
    }).length > 0;

  const realTopCategories = params.menuCategories
    .filter((c) => !c.parent_id && c.active && hasServedItemsIn(c.id))
    .sort((a, b) => a.sort_order - b.sort_order);
  const topCategoryIdByItemId = new Map<string, string>();
  realTopCategories.forEach((top) => {
    itemsForCategoryScope({
      menuItems: servedItems,
      childrenByParent,
      currentTop: top.id,
      currentSubpath: '',
    }).forEach((item) => topCategoryIdByItemId.set(item.id, top.id));
  });
  const recommendedItems = visibleRecommendedMenuItems(servedItems, params.recommendedItemIds);
  const defaultTop = realTopCategories[0]?.id || '';
  const knownTops = new Set<string>(realTopCategories.map((c) => c.id));
  const currentTopId = knownTops.has(params.activeTopId) ? params.activeTopId : defaultTop;

  const subCategories = params.menuCategories
    .filter((c) => c.parent_id === currentTopId && c.active && hasServedItemsIn(c.id))
    .sort((a, b) => a.sort_order - b.sort_order);
  const currentSubpath = subCategories.some((c) => c.id === params.activeSubpath)
    ? params.activeSubpath
    : '';

  return {
    realTopCategories,
    recommendedItems,
    currentTopId,
    subCategories,
    currentSubpath,
    currentItems: itemsForCategoryScope({
      menuItems: servedItems,
      childrenByParent,
      currentTop: currentTopId,
      currentSubpath,
    }),
    servedItems,
    topCategoryIdByItemId,
    buffetHiddenItemIds,
  };
}

/** Rail options; `cartQty` = this table-device's cart qty under that top category. */
export function customerMenuNavTopCategories(
  view: CustomerMenuCatalogView,
  labelForCategory: (category: MenuCategory) => string,
  cart: readonly { menuItemId: string; qty: unknown }[] = [],
): { id: string; label: string; cartQty: number }[] {
  const qtyByTop = new Map<string, number>();
  cart.forEach((line) => {
    const topId = view.topCategoryIdByItemId.get(line.menuItemId);
    if (!topId) return;
    qtyByTop.set(topId, (qtyByTop.get(topId) ?? 0) + coerceCartQty(line.qty));
  });
  return view.realTopCategories.map((cat) => ({
    id: cat.id,
    label: labelForCategory(cat),
    cartQty: qtyByTop.get(cat.id) ?? 0,
  }));
}
