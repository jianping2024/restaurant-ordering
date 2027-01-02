import type { AuthorizedRestaurantId } from '@/lib/permissions/authorized-restaurant-id';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { DishCouponUsage } from '@/lib/coupons/coupon-rules';
import {
  removeMenuItemStorageObjects,
  type MenuItemMediaUrls,
} from '@/lib/dashboard-menu/media';
import { menuMediaStorage } from '@/lib/menu-media-storage-server';
import type { MenuCategory, MenuItem } from '@/types';

export type MenuMutationError = {
  error: string;
  message?: string;
  status: number;
  couponUsage?: DishCouponUsage;
};

export type CategoryBodyFields = {
  name_pt: string;
  name_en: string | null;
  name_zh: string | null;
  item_code: string;
  print_station_id: string | null;
};

export type PrintStationBodyFields = {
  name_pt: string;
  name_en: string | null;
  name_zh: string | null;
  kitchen_enabled?: boolean;
};

export function uniqueViolation(error: { code?: string } | null): boolean {
  return error?.code === '23505';
}

/** Insert/update failure of a menu item row → stable API error. */
export function menuItemWriteError(
  error: { code?: string; message: string } | null,
  fallback: 'insert_failed' | 'update_failed',
): MenuMutationError {
  if (uniqueViolation(error)) {
    return { error: 'item_code_duplicate', message: error?.message, status: 409 };
  }
  return { error: fallback, message: error?.message, status: 500 };
}

/** Sole atomic dish delete: blocks active unsent rounds in DB, cascades closed rounds, then clears Storage. */
export async function deleteMenuItemsChecked(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  itemsToDelete: Array<{ id: string } & MenuItemMediaUrls>,
  fallbackError: 'delete_failed' | 'delete_items_failed',
  /** Staff have seen which coupons and campaigns are for these dishes. */
  couponsConfirmed: boolean,
): Promise<{ ok: true; deletedIds: string[] } | MenuMutationError> {
  if (itemsToDelete.length === 0) return { ok: true, deletedIds: [] };
  const target = {
    p_restaurant_id: restaurantId,
    p_item_ids: itemsToDelete.map((item) => item.id),
  };
  if (!couponsConfirmed) {
    const usage = await admin.rpc('menu_items_coupon_usage', target).single();
    if (usage.error) return { error: fallbackError, message: usage.error.message, status: 500 };
    const { coupons, campaigns } = usage.data as DishCouponUsage;
    if (coupons + campaigns > 0) {
      return { error: 'menu_item_has_coupons', status: 409, couponUsage: { coupons, campaigns } };
    }
  }
  const { data, error } = await admin.rpc('delete_menu_items', target);
  if (error) {
    return { error: fallbackError, message: error.message, status: 500 };
  }
  const payload = data as { ok?: boolean; error?: string; deleted_ids?: unknown } | null;
  if (!payload || payload.ok !== true) {
    if (payload?.error === 'menu_item_in_use') {
      return { error: 'menu_item_in_use', status: 409 };
    }
    return {
      error: fallbackError,
      message: typeof payload?.error === 'string' ? payload.error : undefined,
      status: 500,
    };
  }
  const deletedIds = Array.isArray(payload.deleted_ids)
    ? payload.deleted_ids.filter((id): id is string => typeof id === 'string')
    : [];
  const deletedSet = new Set(deletedIds);
  const storage = menuMediaStorage(admin);
  for (const item of itemsToDelete) {
    if (deletedSet.has(item.id)) {
      await removeMenuItemStorageObjects(storage, item);
    }
  }
  return { ok: true, deletedIds };
}

export function categoryDepth(categoryId: string, categories: MenuCategory[]): number {
  const row = categories.find((c) => c.id === categoryId);
  if (!row?.parent_id) return 1;
  return 1 + categoryDepth(row.parent_id, categories);
}

export async function loadActiveCategories(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
): Promise<MenuCategory[] | MenuMutationError> {
  const { data, error } = await admin
    .from('menu_categories')
    .select('*')
    .eq('restaurant_id', restaurantId)
    .eq('active', true)
    .order('sort_order');
  if (error) {
    return { error: 'menu_categories_query_failed', message: error.message, status: 500 };
  }
  return (data || []) as MenuCategory[];
}

export async function loadMenuItems(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
): Promise<MenuItem[] | MenuMutationError> {
  const { data, error } = await admin
    .from('menu_items')
    .select('*')
    .eq('restaurant_id', restaurantId);
  if (error) {
    return { error: 'menu_items_query_failed', message: error.message, status: 500 };
  }
  return (data || []) as MenuItem[];
}

export async function getCategoryById(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  categoryId: string,
): Promise<MenuCategory | MenuMutationError> {
  const { data, error } = await admin
    .from('menu_categories')
    .select('*')
    .eq('id', categoryId)
    .eq('restaurant_id', restaurantId)
    .eq('active', true)
    .maybeSingle();
  if (error) {
    return { error: 'menu_category_query_failed', message: error.message, status: 500 };
  }
  if (!data) {
    return { error: 'category_not_found', status: 404 };
  }
  return data as MenuCategory;
}

