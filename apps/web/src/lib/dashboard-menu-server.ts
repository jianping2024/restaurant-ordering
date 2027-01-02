import type { AuthorizedRestaurantId } from '@/lib/permissions/authorized-restaurant-id';
import type { SupabaseClient } from '@supabase/supabase-js';
import { normalizeAllergenCodes } from '@/lib/allergens';
import { normalizeFlavorCodes } from '@/lib/flavors';
import { normalizeMenuItemLimitFields } from '@/lib/sushi-buffet-limits';
import { menuItemHasDuplicateCode } from '@/lib/menu-code-uniqueness';
import { normalizeMenuItemCode } from '@/lib/menu-print-label';
import {
  isAllowedMenuVatRate,
  parseMenuVatRate,
} from '@/lib/menu-vat-rate';
import { parseTableIdParam } from '@/lib/restaurant-tables';
import { menuItemSiblingsInScope } from '@/lib/menu-item-order';
import { persistZeroBasedSortOrders } from '@/lib/sort-order-persist';
import { nextSortOrder, orderedIdsMatchSiblingSet } from '@/lib/sort-order';
import {
  parseMenuBlockedAvailabilityBody,
  type MenuBlockedAvailabilityEntry,
} from '@/lib/menu-time-slot';
import { loadMenuTimeSlots } from '@/lib/menu-time-slot-server';
import { invalidateCustomerMenuCatalog } from '@/lib/customer-menu-catalog';
import { normalizeMenuItemNotePresetGroupIds } from '@/lib/menu-note-presets';
import { listRestaurantNotePresetGroupIds } from '@/lib/menu-note-presets-query';
import { listMenuChoiceDictionary } from '@/lib/menu-choice-options-server';
import {
  validateChoiceBindingsForRestaurant,
  validateToppingBindingForRestaurant,
} from '@/lib/menu-dish-order-config-validate';
import { normalizeChoiceBindings } from '@/lib/menu-choice-options';
import { normalizeToppingBinding } from '@/lib/menu-topping-binding';
import {
  parseMenuItemBuffetPricesBody,
  type MenuItemBuffetPriceInput,
} from '@/lib/menu-item-buffet-prices';
import {
  deleteMenuItemsChecked,
  loadActiveCategories,
  loadMenuItems,
  menuItemWriteError,
  type MenuMutationError,
} from '@/lib/dashboard-menu/shared';
import type { MenuCategory, MenuItem } from '@/types';

type MenuItemInput = {
  name_pt: string;
  name_en?: string | null;
  name_zh?: string | null;
  description_pt?: string | null;
  description_en?: string | null;
  description_zh?: string | null;
  price: number;
  vat_rate: number;
  category_id: string;
  item_code: string;
  /** Empty = inherit category default. */
  print_station_ids: string[];
  emoji: string;
  available: boolean;
  note_preset_group_ids: string[];
  allergen_codes: string[];
  flavor_codes: string[];
  choice_bindings: import('@/lib/menu-choice-options').MenuChoiceBinding[];
  topping_binding: import('@/lib/menu-topping-binding').MenuToppingBinding | null;
  is_vegetarian: boolean;
  station_print_pt: boolean;
  station_print_en: boolean;
  station_print_zh: boolean;
  per_person_qty_limit: number | null;
  over_limit_unit_price: number | null;
  /** Default blocked (calendar_kind, time_slot_id) pairs; empty = all served. */
  blocked_availability: MenuBlockedAvailabilityEntry[];
  takeaway_role: 'none' | 'sellable' | 'takeaway_only' | 'packaging';
  takeaway_price: number | null;
  /** Per-buffet dine-in prices + optional availability overrides; replaces the dish's whole set on save. */
  buffet_prices: MenuItemBuffetPriceInput[];
};

function validateMenuItemInput(
  input: MenuItemInput,
  items: MenuItem[],
  categories: MenuCategory[],
  editingId?: string,
): MenuCategory | MenuMutationError {
  const namePt = input.name_pt.trim();
  if (!namePt) {
    return { error: 'name_pt_required', status: 400 };
  }
  if (!Number.isFinite(input.price)) {
    return { error: 'invalid_price', status: 400 };
  }
  if (
    (input.takeaway_role === 'sellable' || input.takeaway_role === 'takeaway_only') &&
    (input.takeaway_price == null ||
      !Number.isFinite(input.takeaway_price) ||
      input.takeaway_price < 0)
  ) {
    return { error: 'invalid_takeaway_price', status: 400 };
  }
  if (
    input.buffet_prices.length > 0 &&
    input.takeaway_role !== 'none' &&
    input.takeaway_role !== 'sellable'
  ) {
    return { error: 'buffet_prices_require_dine_in', status: 400 };
  }
  if (!isAllowedMenuVatRate(input.vat_rate)) {
    return { error: 'invalid_vat_rate', status: 400 };
  }

  const categoryId = parseTableIdParam(input.category_id);
  if (!categoryId) {
    return { error: 'invalid_category_id', status: 400 };
  }
  const category = categories.find((c) => c.id === categoryId);
  if (!category) {
    return { error: 'category_not_found', status: 404 };
  }

  const normalizedCode = normalizeMenuItemCode(input.item_code);
  if (!normalizedCode) {
    return { error: 'item_code_required', status: 400 };
  }
  if (menuItemHasDuplicateCode(items, normalizedCode, editingId)) {
    return { error: 'item_code_duplicate', status: 409 };
  }

  return category;
}

function buildMenuItemPayload(
  restaurantId: AuthorizedRestaurantId,
  category: MenuCategory,
  input: MenuItemInput,
  normalizedCode: string,
) {
  return {
    restaurant_id: restaurantId,
    name_pt: input.name_pt.trim(),
    name_en: input.name_en?.trim() || null,
    name_zh: input.name_zh?.trim() || null,
    description_pt: input.description_pt?.trim() || null,
    description_en: input.description_en?.trim() || null,
    description_zh: input.description_zh?.trim() || null,
    price: input.price,
    vat_rate: input.vat_rate,
    category_id: category.id,
    category: category.name_pt,
    category_en: category.name_en || category.name_pt,
    category_zh: category.name_zh || category.name_pt,
    emoji: input.emoji,
    available: input.available,
    note_preset_group_ids: input.note_preset_group_ids,
    allergen_codes: input.allergen_codes,
    flavor_codes: input.flavor_codes,
    choice_bindings: input.choice_bindings,
    topping_binding: input.topping_binding,
    is_vegetarian: input.is_vegetarian,
    // A name that is empty can never be ticked (station-slip-multilang-names §7).
    station_print_pt: input.station_print_pt,
    station_print_en: input.station_print_en && !!input.name_en?.trim(),
    station_print_zh: input.station_print_zh && !!input.name_zh?.trim(),
    print_station_ids: input.print_station_ids,
    item_code: normalizedCode,
    per_person_qty_limit: input.per_person_qty_limit,
    over_limit_unit_price: input.over_limit_unit_price,
    blocked_availability: input.blocked_availability,
    takeaway_role: input.takeaway_role,
    takeaway_price:
      input.takeaway_role === 'sellable' || input.takeaway_role === 'takeaway_only'
        ? input.takeaway_price
        : null,
  };
}

async function withValidatedNotePresetGroupIds(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  input: MenuItemInput,
): Promise<MenuItemInput | MenuMutationError> {
  const allowed = await listRestaurantNotePresetGroupIds(admin, restaurantId);
  if (!(allowed instanceof Set)) {
    return { error: allowed.error, message: allowed.message, status: allowed.status };
  }
  const keys = normalizeMenuItemNotePresetGroupIds(input.note_preset_group_ids, allowed);
  if (!Array.isArray(keys)) {
    return { error: keys.error, status: keys.status };
  }
  return { ...input, note_preset_group_ids: keys };
}

async function withValidatedDishOrderConfig(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  input: MenuItemInput,
  mainDishId?: string | null,
): Promise<MenuItemInput | MenuMutationError> {
  const dict = await listMenuChoiceDictionary(admin, restaurantId);
  if ('error' in dict) {
    return { error: dict.error, message: dict.message, status: dict.status };
  }
  const bindings = validateChoiceBindingsForRestaurant(
    input.choice_bindings,
    dict.groups,
    dict.options,
  );
  if ('error' in bindings) return bindings;

  const categories = await loadActiveCategories(admin, restaurantId);
  if ('error' in categories) return categories;
  const items = await loadMenuItems(admin, restaurantId);
  if ('error' in items) return items;

  const topping = validateToppingBindingForRestaurant(input.topping_binding, {
    categoryIds: new Set(categories.map((c) => c.id)),
    items,
    mainDishId,
  });
  if (topping && 'error' in topping) return topping;

  return {
    ...input,
    choice_bindings: bindings,
    topping_binding: topping ?? null,
  };
}

async function assertMenuItemPrintStationIds(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  ids: string[],
): Promise<MenuMutationError | null> {
  if (ids.length === 0) return null;
  const { data, error } = await admin
    .from('print_stations')
    .select('id')
    .eq('restaurant_id', restaurantId)
    .in('id', ids);
  if (error) {
    return { error: 'print_stations_query_failed', message: error.message, status: 500 };
  }
  if ((data || []).length !== ids.length) {
    return { error: 'invalid_print_station_ids', status: 400 };
  }
  return null;
}

/** Validate that every slot referenced in dish default / per-buffet blocked_availability belongs to this restaurant. */
async function assertMenuItemBlockedAvailabilitySlotIds(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  input: MenuItemInput,
): Promise<MenuMutationError | null> {
  const referenced = new Set<string>();
  for (const e of input.blocked_availability) referenced.add(e.time_slot_id);
  for (const row of input.buffet_prices) {
    if (row.blocked_availability) {
      for (const e of row.blocked_availability) referenced.add(e.time_slot_id);
    }
  }
  if (referenced.size === 0) return null;
  const slots = await loadMenuTimeSlots(admin, restaurantId);
  const allowed = new Set(slots.map((s) => s.id));
  for (const id of Array.from(referenced)) {
    if (!allowed.has(id)) {
      return { error: 'time_slot_not_found', status: 400 };
    }
  }
  return null;
}

/** Sole write of one dish's buffet price + availability override set (atomic replace RPC). */
async function replaceMenuItemBuffetPrices(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  menuItemId: string,
  prices: MenuItemBuffetPriceInput[],
): Promise<
  | {
      prices: Record<string, number>;
      availability: Record<string, MenuBlockedAvailabilityEntry[] | null>;
    }
  | MenuMutationError
> {
  const { error } = await admin.rpc('replace_menu_item_buffet_prices', {
    p_restaurant_id: restaurantId,
    p_menu_item_id: menuItemId,
    p_prices: prices,
  });
  if (error) {
    // 23503: buffet not in this restaurant (composite FK).
    if (
      error.code === '23503' ||
      /invalid_buffet_prices|duplicate_buffet_price|invalid_blocked_availability/.test(error.message)
    ) {
      return { error: 'invalid_buffet_prices', status: 400 };
    }
    return { error: 'buffet_prices_save_failed', message: error.message, status: 500 };
  }
  return {
    prices: Object.fromEntries(prices.map((row) => [row.buffet_id, row.price])),
    availability: Object.fromEntries(
      prices.map((row) => [row.buffet_id, row.blocked_availability]),
    ),
  };
}

export async function createMenuItem(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  input: MenuItemInput,
): Promise<
  | {
      item: MenuItem;
      buffetPrices: Record<string, number>;
      buffetAvailability: Record<string, MenuBlockedAvailabilityEntry[] | null>;
    }
  | MenuMutationError
> {
  const noteValidated = await withValidatedNotePresetGroupIds(admin, restaurantId, input);
  if ('error' in noteValidated) return noteValidated;
  const validated = await withValidatedDishOrderConfig(admin, restaurantId, noteValidated);
  if ('error' in validated) return validated;

  const [stationErr, slotErr] = await Promise.all([
    assertMenuItemPrintStationIds(admin, restaurantId, validated.print_station_ids),
    assertMenuItemBlockedAvailabilitySlotIds(admin, restaurantId, validated),
  ]);
  if (stationErr) return stationErr;
  if (slotErr) return slotErr;

  const categories = await loadActiveCategories(admin, restaurantId);
  if ('error' in categories) return categories;
  const items = await loadMenuItems(admin, restaurantId);
  if ('error' in items) return items;

  const categoryOrError = validateMenuItemInput(validated, items, categories);
  if ('error' in categoryOrError) return categoryOrError;
  const category = categoryOrError;

  const normalizedCode = normalizeMenuItemCode(validated.item_code)!;
  const categoryItems = menuItemSiblingsInScope(items, category.id);
  const { data, error } = await admin
    .from('menu_items')
    .insert({
      ...buildMenuItemPayload(restaurantId, category, validated, normalizedCode),
      sort_order: nextSortOrder(categoryItems),
    })
    .select()
    .single();

  if (error) return menuItemWriteError(error, 'insert_failed');

  const buffetPrices = await replaceMenuItemBuffetPrices(
    admin,
    restaurantId,
    (data as MenuItem).id,
    validated.buffet_prices,
  );
  await invalidateCustomerMenuCatalog(restaurantId);
  if ('error' in buffetPrices) return buffetPrices;
  return {
    item: data as MenuItem,
    buffetPrices: buffetPrices.prices,
    buffetAvailability: buffetPrices.availability,
  };
}

export async function reorderMenuItems(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  orderedIdsRaw: unknown,
): Promise<{ ok: true } | MenuMutationError> {
  if (!Array.isArray(orderedIdsRaw) || orderedIdsRaw.length === 0) {
    return { error: 'invalid_ordered_ids', status: 400 };
  }
  if (orderedIdsRaw.some((id) => typeof id !== 'string')) {
    return { error: 'invalid_ordered_ids', status: 400 };
  }

  const orderedIds: string[] = [];
  for (const raw of orderedIdsRaw as string[]) {
    const id = parseTableIdParam(raw);
    if (!id) {
      return { error: 'invalid_ordered_ids', status: 400 };
    }
    orderedIds.push(id);
  }
  if (new Set(orderedIds).size !== orderedIds.length) {
    return { error: 'invalid_ordered_ids', status: 400 };
  }

  const { data: firstRow, error: firstError } = await admin
    .from('menu_items')
    .select('id, category_id')
    .eq('id', orderedIds[0]!)
    .eq('restaurant_id', restaurantId)
    .maybeSingle();
  if (firstError) {
    return { error: 'menu_items_query_failed', message: firstError.message, status: 500 };
  }
  if (!firstRow) {
    return { error: 'item_not_found', status: 404 };
  }

  let siblingsQuery = admin
    .from('menu_items')
    .select('id, sort_order, category_id')
    .eq('restaurant_id', restaurantId);
  siblingsQuery = firstRow.category_id
    ? siblingsQuery.eq('category_id', firstRow.category_id)
    : siblingsQuery.is('category_id', null);

  const { data: siblings, error: siblingsError } = await siblingsQuery;
  if (siblingsError) {
    return { error: 'menu_items_query_failed', message: siblingsError.message, status: 500 };
  }

  const siblingRows = siblings ?? [];
  if (!orderedIdsMatchSiblingSet(siblingRows, orderedIds)) {
    return { error: 'reorder_scope_mismatch', status: 400 };
  }

  const scopeMax =
    siblingRows.length === 0 ? -1 : Math.max(...siblingRows.map((row) => row.sort_order));
  const persisted = await persistZeroBasedSortOrders(
    admin,
    'menu_items',
    restaurantId,
    orderedIds,
    scopeMax,
  );
  if ('error' in persisted) {
    return { error: persisted.error, message: persisted.message, status: 500 };
  }

  await invalidateCustomerMenuCatalog(restaurantId);
  return { ok: true };
}

export async function updateMenuItem(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  itemId: string,
  input: MenuItemInput,
): Promise<
  | {
      item: MenuItem;
      buffetPrices: Record<string, number>;
      buffetAvailability: Record<string, MenuBlockedAvailabilityEntry[] | null>;
    }
  | MenuMutationError
> {
  const id = parseTableIdParam(itemId);
  if (!id) {
    return { error: 'invalid_item_id', status: 400 };
  }

  const noteValidated = await withValidatedNotePresetGroupIds(admin, restaurantId, input);
  if ('error' in noteValidated) return noteValidated;
  const validated = await withValidatedDishOrderConfig(
    admin,
    restaurantId,
    noteValidated,
    id,
  );
  if ('error' in validated) return validated;

  const [stationErr, slotErr] = await Promise.all([
    assertMenuItemPrintStationIds(admin, restaurantId, validated.print_station_ids),
    assertMenuItemBlockedAvailabilitySlotIds(admin, restaurantId, validated),
  ]);
  if (stationErr) return stationErr;
  if (slotErr) return slotErr;

  const categories = await loadActiveCategories(admin, restaurantId);
  if ('error' in categories) return categories;
  const items = await loadMenuItems(admin, restaurantId);
  if ('error' in items) return items;

  const existing = items.find((item) => item.id === id && item.restaurant_id === restaurantId);
  if (!existing) {
    return { error: 'item_not_found', status: 404 };
  }

  const categoryOrError = validateMenuItemInput(validated, items, categories, id);
  if ('error' in categoryOrError) return categoryOrError;
  const category = categoryOrError;

  const normalizedCode = normalizeMenuItemCode(validated.item_code)!;
  const categoryChanged = existing.category_id !== category.id;
  const updatePayload = {
    ...buildMenuItemPayload(restaurantId, category, validated, normalizedCode),
    ...(categoryChanged
      ? { sort_order: nextSortOrder(menuItemSiblingsInScope(items, category.id, id)) }
      : {}),
  };
  const { data, error } = await admin
    .from('menu_items')
    .update(updatePayload)
    .eq('id', id)
    .eq('restaurant_id', restaurantId)
    .select()
    .single();

  if (error) return menuItemWriteError(error, 'update_failed');

  const buffetPrices = await replaceMenuItemBuffetPrices(
    admin,
    restaurantId,
    id,
    validated.buffet_prices,
  );
  await invalidateCustomerMenuCatalog(restaurantId);
  if ('error' in buffetPrices) return buffetPrices;
  return {
    item: data as MenuItem,
    buffetPrices: buffetPrices.prices,
    buffetAvailability: buffetPrices.availability,
  };
}

export async function deleteMenuItem(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  itemId: string,
  couponsConfirmed: boolean,
): Promise<{ ok: true } | MenuMutationError> {
  const id = parseTableIdParam(itemId);
  if (!id) {
    return { error: 'invalid_item_id', status: 400 };
  }

  const { data: item, error: queryError } = await admin
    .from('menu_items')
    .select('id, image_url, list_image_url, video_url, rail_video_url')
    .eq('id', id)
    .eq('restaurant_id', restaurantId)
    .maybeSingle();
  if (queryError) {
    return { error: 'item_query_failed', message: queryError.message, status: 500 };
  }
  if (!item) {
    return { error: 'item_not_found', status: 404 };
  }

  const deleted = await deleteMenuItemsChecked(
    admin,
    restaurantId,
    [item],
    'delete_failed',
    couponsConfirmed,
  );
  if ('error' in deleted) return deleted;
  if (deleted.deletedIds.length === 0) {
    return { error: 'item_not_found', status: 404 };
  }
  await invalidateCustomerMenuCatalog(restaurantId);
  return { ok: true };
}

export async function batchSetMenuItemsAvailable(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  itemIds: string[],
  available: boolean,
): Promise<{ ok: true } | MenuMutationError> {
  const ids = itemIds.map((raw) => parseTableIdParam(raw)).filter((id): id is string => !!id);
  if (ids.length === 0) {
    return { error: 'invalid_item_ids', status: 400 };
  }

  const { error } = await admin
    .from('menu_items')
    .update({ available })
    .eq('restaurant_id', restaurantId)
    .in('id', ids);
  if (error) {
    return { error: 'update_failed', message: error.message, status: 500 };
  }
  await invalidateCustomerMenuCatalog(restaurantId);
  return { ok: true };
}

/** Remove one menu media object (photo / list thumb / dish video) by its stored ref. */

export function parseMenuItemBody(raw: Record<string, unknown>): MenuItemInput | MenuMutationError {
  const price = typeof raw.price === 'number' ? raw.price : Number(raw.price);
  const vatRate = parseMenuVatRate(typeof raw.vat_rate === 'string' ? raw.vat_rate : String(raw.vat_rate ?? ''));
  if (vatRate === null) {
    return { error: 'invalid_vat_rate', status: 400 };
  }

  if (typeof raw.name_pt !== 'string' || typeof raw.category_id !== 'string' || typeof raw.item_code !== 'string') {
    return { error: 'invalid_item_body', status: 400 };
  }
  if (typeof raw.emoji !== 'string') {
    return { error: 'invalid_item_body', status: 400 };
  }
  if (
    !Array.isArray(raw.note_preset_group_ids) ||
    raw.note_preset_group_ids.some((key) => typeof key !== 'string')
  ) {
    return { error: 'invalid_item_body', status: 400 };
  }
  const allergenCodes = normalizeAllergenCodes(raw.allergen_codes);
  if (allergenCodes === null) {
    return { error: 'invalid_allergen_codes', status: 400 };
  }
  const flavorCodes = normalizeFlavorCodes(raw.flavor_codes);
  if (flavorCodes === null) {
    return { error: 'invalid_flavor_codes', status: 400 };
  }

  const choiceBindings =
    raw.choice_bindings === undefined ? [] : normalizeChoiceBindings(raw.choice_bindings);
  if (raw.choice_bindings !== undefined && !Array.isArray(raw.choice_bindings)) {
    return { error: 'invalid_choice_bindings', status: 400 };
  }

  let toppingBinding =
    raw.topping_binding === undefined ? null : normalizeToppingBinding(raw.topping_binding);
  if (raw.topping_binding != null && toppingBinding == null) {
    return { error: 'invalid_topping_binding', status: 400 };
  }
  if (raw.topping_binding === null) toppingBinding = null;

  const blockedAvailability =
    raw.blocked_availability === undefined || raw.blocked_availability === null
      ? []
      : parseMenuBlockedAvailabilityBody(raw.blocked_availability);
  if (!blockedAvailability) {
    return { error: 'invalid_time_slot_id', status: 400 };
  }

  const limits = normalizeMenuItemLimitFields({
    per_person_qty_limit: raw.per_person_qty_limit,
    over_limit_unit_price: raw.over_limit_unit_price,
  });
  if (!limits.ok) {
    return { error: limits.error, status: 400 };
  }

  const buffetPrices = parseMenuItemBuffetPricesBody(raw.buffet_prices);
  if (!buffetPrices) {
    return { error: 'invalid_buffet_prices', status: 400 };
  }

  return {
    name_pt: raw.name_pt,
    name_en: typeof raw.name_en === 'string' ? raw.name_en : null,
    name_zh: typeof raw.name_zh === 'string' ? raw.name_zh : null,
    description_pt: typeof raw.description_pt === 'string' ? raw.description_pt : null,
    description_en: typeof raw.description_en === 'string' ? raw.description_en : null,
    description_zh: typeof raw.description_zh === 'string' ? raw.description_zh : null,
    price,
    vat_rate: vatRate,
    category_id: raw.category_id,
    item_code: raw.item_code,
    print_station_ids: parseMenuItemPrintStationIds(raw.print_station_ids),
    emoji: raw.emoji,
    available: raw.available !== false,
    note_preset_group_ids: raw.note_preset_group_ids,
    allergen_codes: allergenCodes,
    flavor_codes: flavorCodes,
    choice_bindings: choiceBindings,
    topping_binding: toppingBinding,
    is_vegetarian: raw.is_vegetarian === true,
    station_print_pt: raw.station_print_pt !== false,
    station_print_en: raw.station_print_en === true,
    station_print_zh: raw.station_print_zh === true,
    per_person_qty_limit: limits.per_person_qty_limit,
    over_limit_unit_price: limits.over_limit_unit_price,
    blocked_availability: blockedAvailability,
    takeaway_role: (() => {
      const role = raw.takeaway_role;
      if (
        role === 'sellable' ||
        role === 'packaging' ||
        role === 'none' ||
        role === 'takeaway_only'
      ) {
        return role;
      }
      return 'none';
    })(),
    takeaway_price: (() => {
      if (raw.takeaway_price == null || raw.takeaway_price === '') return null;
      const n =
        typeof raw.takeaway_price === 'number'
          ? raw.takeaway_price
          : Number(raw.takeaway_price);
      return Number.isFinite(n) ? n : null;
    })(),
    buffet_prices: buffetPrices,
  };
}

/** Sole body parser for dish station binding (empty array = inherit). */
export function parseMenuItemPrintStationIds(raw: unknown): string[] {
  if (raw == null) return [];
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const id = parseTableIdParam(entry);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

