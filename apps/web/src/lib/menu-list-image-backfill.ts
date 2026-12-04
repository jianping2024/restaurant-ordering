import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { invalidateCustomerMenuCatalog } from '@/lib/customer-menu-catalog';
import {
  MENU_IMAGE_LIST_MIME,
  menuImageListObjectKey,
  renderMenuImageListVariant,
} from '@/lib/menu-image-list-variant';
import { menuMediaStorage } from '@/lib/menu-media-storage-server';

const BATCH_SIZE = 25;

const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
};

function mimeFromKey(key: string): string | null {
  const ext = key.split('.').pop()?.toLowerCase() ?? '';
  return MIME_BY_EXT[ext] ?? null;
}

export type MenuListImageBackfillResult = {
  scanned: number;
  generated: number;
  /** GIF / foreign ref / original gone → list ref = detail ref (never retried). */
  reusedDetail: number;
  /** Transient read/encode/write errors — retried on the next run. */
  failed: number;
  /** Stopped at the deadline with rows still to scan. */
  remaining: boolean;
};

/**
 * Sole catch-up for dish rows that have a photo but no `list_image_url` (photos uploaded
 * before list thumbs existed, catalog imports). Same generator as uploads
 * (`renderMenuImageListVariant`). Idempotent: only fills rows whose list ref is still null.
 * Bounded by `deadlineAt` (epoch ms); callers re-run until `remaining` is false.
 */
export async function backfillMenuListImages(
  admin: SupabaseClient,
  options: { deadlineAt: number; restaurantId?: string },
): Promise<MenuListImageBackfillResult> {
  const storage = menuMediaStorage(admin);
  const result: MenuListImageBackfillResult = {
    scanned: 0,
    generated: 0,
    reusedDetail: 0,
    failed: 0,
    remaining: false,
  };
  const touchedRestaurants = new Set<string>();
  let afterId: string | null = null;

  const setListRef = async (row: { id: string }, listRef: string): Promise<boolean> => {
    const { data, error } = await admin
      .from('menu_items')
      .update({ list_image_url: listRef })
      .eq('id', row.id)
      .is('list_image_url', null)
      .select('id');
    if (error) throw new Error(error.message);
    return (data ?? []).length > 0;
  };

  for (;;) {
    if (Date.now() >= options.deadlineAt) {
      result.remaining = true;
      break;
    }
    let query = admin
      .from('menu_items')
      .select('id, restaurant_id, image_url')
      .not('image_url', 'is', null)
      .is('list_image_url', null)
      .order('id', { ascending: true })
      .limit(BATCH_SIZE);
    if (options.restaurantId) query = query.eq('restaurant_id', options.restaurantId);
    if (afterId) query = query.gt('id', afterId);
    const { data: rows, error } = await query;
    if (error) throw new Error(error.message);
    if (!rows || rows.length === 0) break;

    for (const row of rows as Array<{ id: string; restaurant_id: string; image_url: string }>) {
      afterId = row.id;
      result.scanned += 1;
      const imageRef = row.image_url.trim();
      if (!imageRef) continue;
      try {
        const detailKey = storage.keyFromPublicRef(imageRef);
        const original = detailKey ? await storage.get(detailKey) : null;
        const mime = detailKey ? mimeFromKey(detailKey) ?? original?.contentType ?? '' : '';
        const listBody = original ? await renderMenuImageListVariant(original.body, mime) : null;
        if (!detailKey || !original || !listBody) {
          if (await setListRef(row, imageRef)) {
            result.reusedDetail += 1;
            touchedRestaurants.add(row.restaurant_id);
          }
          continue;
        }
        const listKey = menuImageListObjectKey(detailKey);
        await storage.put(listKey, listBody, MENU_IMAGE_LIST_MIME);
        if (await setListRef(row, storage.publicRef(listKey))) {
          result.generated += 1;
          touchedRestaurants.add(row.restaurant_id);
        } else {
          // Photo was replaced meanwhile (upload wrote its own list thumb) — drop ours.
          await storage.remove([listKey]).catch(() => undefined);
        }
      } catch (error) {
        result.failed += 1;
        console.error('[mesa menu-list-images] row failed', row.id, error);
      }
    }
  }

  for (const restaurantId of Array.from(touchedRestaurants)) {
    await invalidateCustomerMenuCatalog(restaurantId);
  }
  return result;
}
