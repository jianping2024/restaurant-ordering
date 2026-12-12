import type { MenuCategory, MenuItem, PrintStation } from '@/types';
import type { MenuNotePreset, MenuNotePresetGroup } from '@/lib/menu-note-presets';
import { listMenuNotePresetDictionary } from '@/lib/menu-note-presets-query';
import type { MenuChoiceGroup, MenuChoiceOption } from '@/lib/menu-choice-options';
import { listMenuChoiceDictionary } from '@/lib/menu-choice-options-server';
import { normalizeChoiceBindings } from '@/lib/menu-choice-options';
import { normalizeToppingBinding } from '@/lib/menu-topping-binding';
import {
  coerceMenuBlockedAvailability,
  type MenuItemBuffetAvailabilityMap,
  type MenuTimeSlot,
} from '@/lib/menu-time-slot';
import { loadMenuTimeSlots } from '@/lib/menu-time-slot-server';
import { getDashboardAccess, getDashboardOperationalContext } from '@/lib/dashboard-access-cached';
import { dashboardAccessPrincipal } from '@/lib/dashboard-access';
import { can } from '@/lib/permissions/can';
import { isRestaurantFeatureEnabled } from '@/lib/restaurant-features';
import { DISH_VIDEO_GATE_RESTAURANT_COLUMNS } from '@/lib/menu-dish-video';
import { resolveDishVideoAccess } from '@/lib/menu-dish-video-access';
import type { MenuItemBuffetPriceMap } from '@/lib/instore-takeaway';
import { loadMenuItemBuffetConfigMaps } from '@/lib/menu-item-buffet-prices';
import type { Buffet } from '@/types';

export type DashboardMenu =
  | {
      restaurantId: string;
      menuItems: MenuItem[];
      menuCategories: MenuCategory[];
      printStations: PrintStation[];
      recommendedItemIds: string[];
      notePresetGroups: MenuNotePresetGroup[];
      notePresets: MenuNotePreset[];
      choiceGroups: MenuChoiceGroup[];
      choiceOptions: MenuChoiceOption[];
      /** Slot choices for the dish availability matrix. */
      menuTimeSlots: MenuTimeSlot[];
      /** Dish form「Buffet 价格」rows (same map shape as the guest catalog). */
      menuItemBuffetPrices: MenuItemBuffetPriceMap;
      /** Dish form per-buffet availability overrides (`null` = inherit dish default). */
      menuItemBuffetAvailability: MenuItemBuffetAvailabilityMap;
      /** Buffets for the dish form picker (active ones are offered; disabled keep their rows). */
      buffets: Array<Pick<Buffet, 'id' | 'name' | 'is_active'>>;
      canManagePrintStations: boolean;
      /** Pro `menu_dish_video` + `dashboard.menu.video.manage`: generate/change dish videos. */
      canManageDishVideo: boolean;
      /** Pro `menu_dish_video` effective: show which dishes have a video. */
      dishVideoPro: boolean;
      /** Store flag menu_flavor_hints_enabled (default false). */
      flavorHintsEnabled: boolean;
      takeawayOrderingEnabled: boolean;
    }
  | { error: string; status: number };

export async function loadDashboardMenu(restaurantId: string): Promise<DashboardMenu> {
  const ctx = await getDashboardOperationalContext('dashboard.menu.view', restaurantId);
  if ('error' in ctx) {
    return { error: ctx.error, status: ctx.status };
  }

  const principal = dashboardAccessPrincipal(await getDashboardAccess(restaurantId));
  const canManagePrintStations = can(
    principal?.capabilities ?? new Set(),
    'dashboard.menu.print_stations.manage',
  );

  const [
    { data: menuItems, error: itemsError },
    { data: menuCategories, error: categoriesError },
    { data: printStations, error: stationsError },
    { data: recommended, error: recommendedError },
    noteDictionary,
    choiceDictionary,
    { data: restaurantFlags },
    menuTimeSlots,
    buffetConfig,
    { data: buffets, error: buffetsError },
  ] = await Promise.all([
    ctx.admin
      .from('menu_items')
      .select('*')
      .eq('restaurant_id', ctx.restaurantId)
      .order('category_id')
      .order('sort_order'),
    ctx.admin
      .from('menu_categories')
      .select('*')
      .eq('restaurant_id', ctx.restaurantId)
      .eq('active', true)
      .order('sort_order'),
    ctx.admin
      .from('print_stations')
      .select('*')
      .eq('restaurant_id', ctx.restaurantId)
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true }),
    ctx.admin
      .from('menu_recommended_items')
      .select('menu_item_id')
      .eq('restaurant_id', ctx.restaurantId)
      .order('sort_order'),
    listMenuNotePresetDictionary(ctx.admin, ctx.restaurantId),
    listMenuChoiceDictionary(ctx.admin, ctx.restaurantId),
    ctx.admin
      .from('restaurants')
      .select(DISH_VIDEO_GATE_RESTAURANT_COLUMNS)
      .eq('id', ctx.restaurantId)
      .maybeSingle(),
    loadMenuTimeSlots(ctx.admin, ctx.restaurantId),
    loadMenuItemBuffetConfigMaps(ctx.admin, ctx.restaurantId),
    ctx.admin
      .from('buffets')
      .select('id, name, is_active')
      .eq('restaurant_id', ctx.restaurantId)
      .order('name'),
  ]);

  if (itemsError) {
    return { error: 'menu_items_query_failed', status: 500 };
  }
  if (categoriesError) {
    return { error: 'menu_categories_query_failed', status: 500 };
  }
  if (stationsError) {
    return { error: 'print_stations_query_failed', status: 500 };
  }
  if (recommendedError) {
    return { error: 'recommended_query_failed', status: 500 };
  }
  if (buffetsError) {
    return { error: 'buffets_query_failed', status: 500 };
  }
  if ('error' in noteDictionary) {
    return { error: noteDictionary.error, status: noteDictionary.status };
  }
  if ('error' in choiceDictionary) {
    return { error: choiceDictionary.error, status: choiceDictionary.status };
  }
  const dishVideo = restaurantFlags
    ? await resolveDishVideoAccess(restaurantFlags, principal?.capabilities ?? null)
    : { pro: false, canManage: false };

  return {
    restaurantId: ctx.restaurantId,
    menuItems: ((menuItems || []) as MenuItem[]).map((row) => ({
      ...row,
      blocked_availability: coerceMenuBlockedAvailability(row.blocked_availability),
      choice_bindings: normalizeChoiceBindings(row.choice_bindings),
      topping_binding: normalizeToppingBinding(row.topping_binding ?? null),
    })),
    menuCategories: (menuCategories || []) as MenuCategory[],
    printStations: (printStations ?? []) as PrintStation[],
    recommendedItemIds: (recommended || []).map((row) => String(row.menu_item_id)),
    notePresetGroups: noteDictionary.groups,
    notePresets: noteDictionary.presets,
    choiceGroups: choiceDictionary.groups,
    choiceOptions: choiceDictionary.options,
    menuTimeSlots,
    menuItemBuffetPrices: buffetConfig.prices,
    menuItemBuffetAvailability: buffetConfig.availability,
    buffets: (buffets ?? []) as Array<Pick<Buffet, 'id' | 'name' | 'is_active'>>,
    canManagePrintStations,
    canManageDishVideo: dishVideo.canManage,
    dishVideoPro: dishVideo.pro,
    flavorHintsEnabled: isRestaurantFeatureEnabled(
      restaurantFlags?.feature_flags,
      'menu_flavor_hints_enabled',
    ),
    takeawayOrderingEnabled: isRestaurantFeatureEnabled(
      restaurantFlags?.feature_flags,
      'takeaway_ordering',
    ),
  };
}
