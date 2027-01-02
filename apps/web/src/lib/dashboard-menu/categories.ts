import type { AuthorizedRestaurantId } from '@/lib/permissions/authorized-restaurant-id';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  collectCategorySubtreeIds,
  MAX_MENU_CATEGORY_DEPTH,
  sortCategoryIdsLeavesFirst,
} from '@/lib/menu-admin';
import { siblingCategoryHasDuplicateCode } from '@/lib/menu-code-uniqueness';
import { menuCategorySiblingsInScope } from '@/lib/menu-category-order';
import { persistZeroBasedSortOrders } from '@/lib/sort-order-persist';
import { nextSortOrder, orderedIdsMatchSiblingSet } from '@/lib/sort-order';
import { invalidateCustomerMenuCatalog } from '@/lib/customer-menu-catalog';
import {
  compareMenuItemsForDisplay,
  menuItemSiblingsInScope,
} from '@/lib/menu-item-order';
import { normalizeMenuItemCode } from '@/lib/menu-print-label';
import { parseTableIdParam } from '@/lib/restaurant-tables';
import {
  categoryDepth,
  deleteMenuItemsChecked,
  getCategoryById,
  loadActiveCategories,
  loadMenuItems,
  uniqueViolation,
  type CategoryBodyFields,
  type MenuMutationError,
} from '@/lib/dashboard-menu/shared';
import type { MenuCategory } from '@/types';

export function parseCategoryBody(
  raw: Record<string, unknown>,
): CategoryBodyFields | MenuMutationError {
  if (typeof raw.name_pt !== 'string' || typeof raw.item_code !== 'string') {
    return { error: 'invalid_category_body', status: 400 };
  }
  return {
    name_pt: raw.name_pt,
    name_en: typeof raw.name_en === 'string' ? raw.name_en : null,
    name_zh: typeof raw.name_zh === 'string' ? raw.name_zh : null,
    item_code: raw.item_code,
    print_station_id: typeof raw.print_station_id === 'string' ? raw.print_station_id : null,
  };
}

export function parseCategoryParentId(
  raw: Record<string, unknown>,
): string | null | MenuMutationError {
  if (raw.parent_id === null || raw.parent_id === undefined) return null;
  if (typeof raw.parent_id === 'string') return raw.parent_id;
  return { error: 'invalid_parent_id', status: 400 };
}


export async function createMenuCategory(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  input: {
    parent_id?: string | null;
    name_pt: string;
    name_en?: string | null;
    name_zh?: string | null;
    item_code: string;
    print_station_id?: string | null;
  },
): Promise<{ category: MenuCategory } | MenuMutationError> {
  const namePt = input.name_pt.trim();
  if (!namePt) {
    return { error: 'name_pt_required', status: 400 };
  }
  const normalizedCode = normalizeMenuItemCode(input.item_code);
  if (!normalizedCode) {
    return { error: 'category_code_required', status: 400 };
  }

  const parentId = input.parent_id ? parseTableIdParam(input.parent_id) : null;
  if (input.parent_id && !parentId) {
    return { error: 'invalid_parent_id', status: 400 };
  }

  const categories = await loadActiveCategories(admin, restaurantId);
  if ('error' in categories) return categories;

  if (parentId) {
    const parent = categories.find((c) => c.id === parentId);
    if (!parent) {
      return { error: 'parent_not_found', status: 404 };
    }
    if (categoryDepth(parentId, categories) >= MAX_MENU_CATEGORY_DEPTH) {
      return { error: 'category_depth_exceeded', status: 400 };
    }
  }

  if (siblingCategoryHasDuplicateCode(categories, parentId, normalizedCode)) {
    return { error: 'category_code_duplicate', status: 409 };
  }

  const siblings = menuCategorySiblingsInScope(categories, parentId);
  const { data, error } = await admin
    .from('menu_categories')
    .insert({
      restaurant_id: restaurantId,
      parent_id: parentId,
      name_pt: namePt,
      name_en: input.name_en?.trim() || null,
      name_zh: input.name_zh?.trim() || null,
      item_code: normalizedCode,
      print_station_id: input.print_station_id || null,
      sort_order: nextSortOrder(siblings),
      active: true,
    })
    .select()
    .single();

  if (error) {
    return {
      error: uniqueViolation(error) ? 'category_code_duplicate' : 'insert_failed',
      message: error.message,
      status: uniqueViolation(error) ? 409 : 500,
    };
  }

  await invalidateCustomerMenuCatalog(restaurantId);
  return { category: data as MenuCategory };
}

export async function updateMenuCategory(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  categoryId: string,
  input: {
    name_pt: string;
    name_en?: string | null;
    name_zh?: string | null;
    item_code: string;
    print_station_id?: string | null;
  },
): Promise<{ category: MenuCategory } | MenuMutationError> {
  const id = parseTableIdParam(categoryId);
  if (!id) {
    return { error: 'invalid_category_id', status: 400 };
  }

  const existing = await getCategoryById(admin, restaurantId, id);
  if ('error' in existing) return existing;

  const namePt = input.name_pt.trim();
  if (!namePt) {
    return { error: 'name_pt_required', status: 400 };
  }
  const normalizedCode = normalizeMenuItemCode(input.item_code);
  if (!normalizedCode) {
    return { error: 'category_code_required', status: 400 };
  }

  const categories = await loadActiveCategories(admin, restaurantId);
  if ('error' in categories) return categories;

  const parentId = existing.parent_id ?? null;
  if (siblingCategoryHasDuplicateCode(categories, parentId, normalizedCode, id)) {
    return { error: 'category_code_duplicate', status: 409 };
  }

  const { data, error } = await admin
    .from('menu_categories')
    .update({
      name_pt: namePt,
      name_en: input.name_en?.trim() || null,
      name_zh: input.name_zh?.trim() || null,
      item_code: normalizedCode,
      print_station_id: input.print_station_id || null,
    })
    .eq('id', id)
    .eq('restaurant_id', restaurantId)
    .select()
    .single();

  if (error) {
    return {
      error: uniqueViolation(error) ? 'category_code_duplicate' : 'update_failed',
      message: error.message,
      status: uniqueViolation(error) ? 409 : 500,
    };
  }

  await invalidateCustomerMenuCatalog(restaurantId);
  return { category: data as MenuCategory };
}

export async function reorderMenuCategories(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  parentId: string | null,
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

  if (parentId) {
    const parent = await getCategoryById(admin, restaurantId, parentId);
    if ('error' in parent) return parent;
  }

  const categories = await loadActiveCategories(admin, restaurantId);
  if ('error' in categories) return categories;

  const siblingRows = menuCategorySiblingsInScope(categories, parentId);
  if (!orderedIdsMatchSiblingSet(siblingRows, orderedIds)) {
    return { error: 'reorder_scope_mismatch', status: 400 };
  }

  const scopeMax =
    siblingRows.length === 0 ? -1 : Math.max(...siblingRows.map((row) => row.sort_order));
  const persisted = await persistZeroBasedSortOrders(
    admin,
    'menu_categories',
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

export async function deleteMenuCategory(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  input: {
    category_id: string;
    mode: 'empty' | 'migrate' | 'delete_all';
    migrate_target_id?: string | null;
    confirm_coupons: boolean;
  },
): Promise<{ ok: true } | MenuMutationError> {
  const categoryId = parseTableIdParam(input.category_id);
  if (!categoryId) {
    return { error: 'invalid_category_id', status: 400 };
  }

  const categories = await loadActiveCategories(admin, restaurantId);
  if ('error' in categories) return categories;

  const category = categories.find((c) => c.id === categoryId);
  if (!category) {
    return { error: 'category_not_found', status: 404 };
  }

  const subtreeIds = collectCategorySubtreeIds(categoryId, categories);
  const subtreeSet = new Set(subtreeIds);
  const items = await loadMenuItems(admin, restaurantId);
  if ('error' in items) return items;

  const linkedInSubtree = items.filter(
    (item) => item.category_id && subtreeSet.has(item.category_id),
  );

  if (input.mode === 'migrate') {
    const migrateTargetId = parseTableIdParam(input.migrate_target_id);
    if (!migrateTargetId) {
      return { error: 'invalid_migrate_target', status: 400 };
    }
    if (subtreeSet.has(migrateTargetId)) {
      return { error: 'migrate_target_in_subtree', status: 400 };
    }
    const target = categories.find((c) => c.id === migrateTargetId);
    if (!target) {
      return { error: 'migrate_target_not_found', status: 404 };
    }
    const targetSiblings = menuItemSiblingsInScope(items, target.id);
    let nextOrder = nextSortOrder(targetSiblings);
    const migrating = [...linkedInSubtree].sort(compareMenuItemsForDisplay);
    for (const item of migrating) {
      const { error: moveError } = await admin
        .from('menu_items')
        .update({
          category_id: target.id,
          category: target.name_pt,
          category_en: target.name_en || target.name_pt,
          category_zh: target.name_zh || target.name_pt,
          sort_order: nextOrder++,
        })
        .eq('id', item.id)
        .eq('restaurant_id', restaurantId);
      if (moveError) {
        return { error: 'migrate_failed', message: moveError.message, status: 500 };
      }
    }
  } else if (linkedInSubtree.length > 0) {
    if (input.mode !== 'delete_all') {
      return { error: 'category_has_linked_items', status: 409 };
    }
    const deleted = await deleteMenuItemsChecked(
      admin,
      restaurantId,
      linkedInSubtree,
      'delete_items_failed',
      input.confirm_coupons,
    );
    if ('error' in deleted) return deleted;
  }

  for (const cid of sortCategoryIdsLeavesFirst(subtreeIds, categories)) {
    const { error } = await admin
      .from('menu_categories')
      .delete()
      .eq('id', cid)
      .eq('restaurant_id', restaurantId);
    if (error) {
      return { error: 'delete_category_failed', message: error.message, status: 500 };
    }
  }

  await invalidateCustomerMenuCatalog(restaurantId);
  return { ok: true };
}

