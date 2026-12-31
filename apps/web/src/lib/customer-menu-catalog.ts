import { revalidateTag, unstable_cache } from 'next/cache';
import { createAdminClient } from '@/lib/supabase/admin';
import {
  DISH_VIDEO_GATE_RESTAURANT_COLUMNS,
  type DishVideoGateRestaurant,
} from '@/lib/menu-dish-video';
import type { MenuCategory, MenuItem } from '@/types';
import {
  buildMenuNotePresetCatalog,
  type MenuNotePresetCatalog,
} from '@/lib/menu-note-presets';
import { listMenuNotePresetDictionary } from '@/lib/menu-note-presets-query';
import {
  buildMenuChoiceCatalog,
  normalizeChoiceBindings,
  type MenuChoiceCatalog,
} from '@/lib/menu-choice-options';
import { listMenuChoiceDictionary } from '@/lib/menu-choice-options-server';
import { normalizeToppingBinding } from '@/lib/menu-topping-binding';
import {
  coerceMenuBlockedAvailability,
  type MenuCalendarConfig,
  type MenuItemBuffetAvailabilityMap,
  type MenuTimeSlot,
} from '@/lib/menu-time-slot';
import { loadMenuCalendarConfig, loadMenuTimeSlots } from '@/lib/menu-time-slot-server';
import type { MenuItemBuffetPriceMap } from '@/lib/instore-takeaway';
import { loadMenuItemBuffetConfigMaps } from '@/lib/menu-item-buffet-prices';

export function customerMenuCatalogTag(restaurantId: string): string {
  return `customer-menu-catalog:${restaurantId}`;
}

/** Read restaurant menu catalog version (customer freshness token). */
export async function loadCustomerMenuCatalogVersion(restaurantId: string): Promise<number> {
  const admin = createAdminClient();
  const { data, error } = await admin
    .from('restaurants')
    .select('menu_catalog_version')
    .eq('id', restaurantId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return Number(data?.menu_catalog_version ?? 0);
}

async function bumpCustomerMenuCatalogVersion(restaurantId: string): Promise<number> {
  const admin = createAdminClient();
  const current = await loadCustomerMenuCatalogVersion(restaurantId);
  const next = current + 1;
  const { error } = await admin
    .from('restaurants')
    .update({ menu_catalog_version: next })
    .eq('id', restaurantId);
  if (error) throw new Error(error.message);
  // Guest Realtime doorbell (narrow table — do not CDC full restaurants rows).
  const { error: signalError } = await admin.from('menu_catalog_signals').upsert(
    { restaurant_id: restaurantId, version: next, bumped_at: new Date().toISOString() },
    { onConflict: 'restaurant_id' },
  );
  if (signalError) throw new Error(signalError.message);
  return next;
}

/**
 * After dashboard menu writes: bump durable version + guest doorbell row, then invalidate
 * Next data cache. Sole invalidation entry — callers must await.
 */
export async function invalidateCustomerMenuCatalog(restaurantId: string): Promise<void> {
  await bumpCustomerMenuCatalogVersion(restaurantId);
  revalidateTag(customerMenuCatalogTag(restaurantId));
}

export type CustomerMenuCatalogRows = {
  menuItems: MenuItem[];
  menuCategories: MenuCategory[];
  recommendedItemIds: string[];
  notePresetCatalog: MenuNotePresetCatalog;
  /** Active 口味分组 dictionary for guest detail picks. */
  choiceCatalog: MenuChoiceCatalog;
  /** Slot windows for dish availability schedule. */
  menuTimeSlots: MenuTimeSlot[];
  /** Calendar overrides + Friday weekend cutoff matching SQL `buffet_calendar_kind`. */
  menuCalendarConfig: MenuCalendarConfig;
  /** Per-buffet dine-in dish prices; priced per table via `menuItemWithChannelDisplayPrice`. */
  menuItemBuffetPrices: MenuItemBuffetPriceMap;
  /** Per-buffet dine-in availability overrides (`null` = inherit dish default). */
  menuItemBuffetAvailability: MenuItemBuffetAvailabilityMap;
};

function normalizeCatalogMenuItems(rows: MenuItem[]): MenuItem[] {
  return rows.map((row) => ({
    ...row,
    blocked_availability: coerceMenuBlockedAvailability(row.blocked_availability),
    choice_bindings: normalizeChoiceBindings(row.choice_bindings),
    topping_binding: normalizeToppingBinding(row.topping_binding ?? null),
  }));
}

/** Cached shape: display rows + the restaurant fields the dish-video gate needs (never sent to guests). */
export type CustomerMenuCatalogCached = CustomerMenuCatalogRows & {
  dishVideoGate: DishVideoGateRestaurant | null;
  /** DB `menu_catalog_version` this payload was loaded under (cache key). */
  catalogVersion: number;
};

/**
 * Guest-facing menu_items projection — excludes staff/internal fields
 * (print_station_ids, station_print_*, vat_rate, created_at).
 */
const CUSTOMER_MENU_ITEM_SELECT =
  'id, restaurant_id, name_pt, name_en, name_zh, description_pt, description_en, description_zh, price, per_person_qty_limit, over_limit_unit_price, category, category_id, item_code, category_en, category_zh, emoji, image_url, list_image_url, video_url, rail_video_url, video_effect, note_preset_group_ids, allergen_codes, flavor_codes, choice_bindings, topping_binding, is_vegetarian, blocked_availability, takeaway_role, takeaway_price, available, sort_order' as const;

/**
 * Guest-facing menu_categories projection — excludes staff/internal fields
 * (print_station_id, created_at).
 */
const CUSTOMER_MENU_CATEGORY_SELECT =
  'id, restaurant_id, parent_id, name_pt, name_en, name_zh, item_code, sort_order, active' as const;

async function loadCustomerMenuCatalogUncached(
  restaurantId: string,
  catalogVersion: number,
): Promise<CustomerMenuCatalogCached> {
  const admin = createAdminClient();
  const [
    { data: menuItems },
    { data: menuCategories },
    { data: recommended },
    noteDictionary,
    choiceDictionary,
    menuTimeSlots,
    menuCalendarConfig,
    { data: dishVideoGate },
    buffetConfig,
  ] = await Promise.all([
    admin
      .from('menu_items')
      .select(CUSTOMER_MENU_ITEM_SELECT)
      .eq('restaurant_id', restaurantId)
      .order('category_id')
      .order('sort_order'),
    admin
      .from('menu_categories')
      .select(CUSTOMER_MENU_CATEGORY_SELECT)
      .eq('restaurant_id', restaurantId)
      .eq('active', true)
      .order('sort_order'),
    admin
      .from('menu_recommended_items')
      .select('menu_item_id')
      .eq('restaurant_id', restaurantId)
      .order('sort_order'),
    listMenuNotePresetDictionary(admin, restaurantId),
    listMenuChoiceDictionary(admin, restaurantId),
    loadMenuTimeSlots(admin, restaurantId),
    loadMenuCalendarConfig(admin, restaurantId),
    admin.from('restaurants').select(DISH_VIDEO_GATE_RESTAURANT_COLUMNS).eq('id', restaurantId).maybeSingle(),
    loadMenuItemBuffetConfigMaps(admin, restaurantId),
  ]);

  if ('error' in noteDictionary) {
    throw new Error(noteDictionary.message || noteDictionary.error);
  }
  if ('error' in choiceDictionary) {
    throw new Error(choiceDictionary.message || choiceDictionary.error);
  }

  return {
    menuItems: normalizeCatalogMenuItems((menuItems || []) as MenuItem[]),
    menuCategories: (menuCategories || []) as MenuCategory[],
    recommendedItemIds: (recommended || []).map((row) => String(row.menu_item_id)),
    notePresetCatalog: buildMenuNotePresetCatalog(
      noteDictionary.groups,
      noteDictionary.presets,
    ),
    choiceCatalog: buildMenuChoiceCatalog(
      choiceDictionary.groups,
      choiceDictionary.options,
    ),
    menuTimeSlots,
    menuCalendarConfig,
    menuItemBuffetPrices: buffetConfig.prices,
    menuItemBuffetAvailability: buffetConfig.availability,
    dishVideoGate: (dishVideoGate as DishVideoGateRestaurant | null) ?? null,
    catalogVersion,
  };
}

/**
 * Customer-facing menu catalog (items + active categories).
 * Cache key includes {@link loadCustomerMenuCatalogVersion} so a bump cannot serve a stale body
 * under a new version; tag invalidation still drops old entries early.
 * Durable client freshness remains `menu_catalog_version` + ensure(knownVersion).
 */
export async function loadCustomerMenuCatalog(
  restaurantId: string,
): Promise<CustomerMenuCatalogCached> {
  const catalogVersion = await loadCustomerMenuCatalogVersion(restaurantId);
  return unstable_cache(
    async () => loadCustomerMenuCatalogUncached(restaurantId, catalogVersion),
    ['customer-menu-catalog-v2', restaurantId, String(catalogVersion)],
    {
      revalidate: 60,
      tags: [customerMenuCatalogTag(restaurantId)],
    },
  )();
}
