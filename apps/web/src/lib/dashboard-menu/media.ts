import { randomUUID } from 'node:crypto';
import type { AuthorizedRestaurantId } from '@/lib/permissions/authorized-restaurant-id';
import { parseTableIdParam } from '@/lib/restaurant-tables';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { MenuMediaStorage } from '@mesa/shared/menu-media-storage';
import { MENU_IMAGE_MAX_BYTES, menuImageObjectPath } from '@/lib/menu-image';
import {
  MENU_IMAGE_LIST_MIME,
  menuImageListObjectKey,
  renderMenuImageListVariant,
} from '@/lib/menu-image-list-variant';
import { menuMediaStorage } from '@/lib/menu-media-storage-server';
import { invalidateCustomerMenuCatalog } from '@/lib/customer-menu-catalog';
import {
  DISH_VIDEO_MAX_BYTES,
  DISH_VIDEO_MIME,
  dishVideoObjectPath,
  isDishVideoEffect,
} from '@/lib/menu-dish-video';
import type { MenuMutationError } from '@/lib/dashboard-menu/shared';
import type { MenuItem } from '@/types';

const ALLOWED_IMAGE_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);


async function removeMenuStorageObject(
  storage: MenuMediaStorage,
  publicUrl: string | null | undefined,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const key = storage.keyFromPublicRef(publicUrl);
  if (!key) return { ok: true };
  try {
    // Missing objects (legacy ref / other env) are fine — nothing left to delete.
    await storage.remove([key]);
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

export type MenuItemMediaUrls = Pick<
  MenuItem,
  'image_url' | 'list_image_url' | 'video_url' | 'rail_video_url'
>;

/** Sole cleanup when a dish row goes away: photo + list thumb + both dish videos. */
export async function removeMenuItemStorageObjects(storage: MenuMediaStorage, item: MenuItemMediaUrls) {
  await removeMenuStorageObject(storage, item.image_url);
  await removeMenuStorageObject(storage, item.list_image_url);
  await removeMenuStorageObject(storage, item.video_url);
  await removeMenuStorageObject(storage, item.rail_video_url);
}


export type MenuItemMediaInput = {
  /** New compressed photo (browser letterbox + compress), or null to keep / strip. */
  file: File | null;
  stripImage: boolean;
  /** New dish videos encoded in the staff browser from the final photo. */
  video: { detail: File; rail: File; effect: string } | null;
  /** Drop the current videos while keeping the photo (effect "none"). */
  stripVideo: boolean;
  /** Pro `menu_dish_video` + `dashboard.menu.video.manage` (resolveDishVideoAccess). */
  canManageVideo: boolean;
};

function trimmedUrl(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

/**
 * Sole dish photo + motion-video write. Any photo change clears the videos unless new
 * videos come in the same request (a video always matches the photo it was made from).
 */
export async function setMenuItemImage(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  itemId: string,
  input: MenuItemMediaInput,
): Promise<{ item: MenuItem } | MenuMutationError> {
  const id = parseTableIdParam(itemId);
  if (!id) {
    return { error: 'invalid_item_id', status: 400 };
  }
  const { file, stripImage, video, stripVideo, canManageVideo } = input;
  if ((video || stripVideo) && !canManageVideo) {
    return { error: 'dish_video_forbidden', status: 403 };
  }
  if (video && (stripImage || stripVideo)) {
    return { error: 'invalid_media_request', status: 400 };
  }
  if (file && (!ALLOWED_IMAGE_MIME.has(file.type) || file.size > MENU_IMAGE_MAX_BYTES)) {
    return { error: 'invalid_image', status: 400 };
  }
  if (
    video &&
    (!isDishVideoEffect(video.effect) ||
      [video.detail, video.rail].some((f) => f.type !== DISH_VIDEO_MIME || f.size > DISH_VIDEO_MAX_BYTES))
  ) {
    return { error: 'invalid_video', status: 400 };
  }

  const { data: existing, error: queryError } = await admin
    .from('menu_items')
    .select('*')
    .eq('id', id)
    .eq('restaurant_id', restaurantId)
    .maybeSingle();
  if (queryError) {
    return { error: 'item_query_failed', message: queryError.message, status: 500 };
  }
  if (!existing) {
    return { error: 'item_not_found', status: 404 };
  }

  const previous = {
    image_url: trimmedUrl(existing.image_url),
    list_image_url: trimmedUrl(existing.list_image_url),
    video_url: trimmedUrl(existing.video_url),
    rail_video_url: trimmedUrl(existing.rail_video_url),
    video_effect: trimmedUrl(existing.video_effect),
  };
  const imageChanges =
    Boolean(file) ||
    (stripImage && (previous.image_url != null || previous.list_image_url != null));
  const finalHasImage = file ? true : stripImage ? false : previous.image_url != null;
  if (video && !finalHasImage) {
    return { error: 'image_required_for_video', status: 400 };
  }
  const videoClears = !video && previous.video_url != null && (imageChanges || stripVideo);
  if (!imageChanges && !video && !videoClears) {
    return { item: existing as MenuItem };
  }

  const storage = menuMediaStorage(admin);
  const uploadedKeys: string[] = [];
  const rollbackUploads = async () => {
    if (uploadedKeys.length === 0) return;
    await storage.remove(uploadedKeys).catch(() => undefined);
  };
  const upload = async (key: string, body: Uint8Array, contentType: string) => {
    try {
      await storage.put(key, body, contentType);
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
    uploadedKeys.push(key);
    return null;
  };

  const patch: Record<string, string | null> = {};
  if (file) {
    const detailBody = new Uint8Array(await file.arrayBuffer());
    let listBody: Uint8Array | null;
    try {
      listBody = await renderMenuImageListVariant(detailBody, file.type);
    } catch (error) {
      return {
        error: 'invalid_image',
        message: error instanceof Error ? error.message : String(error),
        status: 400,
      };
    }
    const detailKey = menuImageObjectPath(restaurantId, id, file.type, randomUUID());
    const failed = await upload(detailKey, detailBody, file.type);
    if (failed) return { error: 'upload_failed', message: failed, status: 500 };
    patch.image_url = storage.publicRef(detailKey);
    if (listBody) {
      const listKey = menuImageListObjectKey(detailKey);
      const listFailed = await upload(listKey, listBody, MENU_IMAGE_LIST_MIME);
      if (listFailed) {
        await rollbackUploads();
        return { error: 'upload_failed', message: listFailed, status: 500 };
      }
      patch.list_image_url = storage.publicRef(listKey);
    } else {
      // GIF: the animated detail object doubles as its own list thumb.
      patch.list_image_url = patch.image_url;
    }
  } else if (imageChanges) {
    patch.image_url = null;
    patch.list_image_url = null;
  }
  if (video) {
    const key = randomUUID();
    for (const variant of ['detail', 'rail'] as const) {
      const path = dishVideoObjectPath(restaurantId, id, variant, key);
      const failed = await upload(
        path,
        new Uint8Array(await video[variant].arrayBuffer()),
        video[variant].type,
      );
      if (failed) {
        await rollbackUploads();
        return { error: 'upload_failed', message: failed, status: 500 };
      }
      patch[variant === 'detail' ? 'video_url' : 'rail_video_url'] = storage.publicRef(path);
    }
    patch.video_effect = video.effect;
  } else if (videoClears) {
    patch.video_url = null;
    patch.rail_video_url = null;
    patch.video_effect = null;
  }

  const { data, error } = await admin
    .from('menu_items')
    .update(patch)
    .eq('id', id)
    .eq('restaurant_id', restaurantId)
    .select()
    .single();
  if (error) {
    await rollbackUploads();
    return { error: 'update_failed', message: error.message, status: 500 };
  }

  const obsolete = Array.from(
    new Set(
      (['image_url', 'list_image_url', 'video_url', 'rail_video_url'] as const)
        .filter((key) => key in patch && previous[key] && previous[key] !== patch[key])
        .map((key) => previous[key]),
    ),
  );
  for (const url of obsolete) {
    const removed = await removeMenuStorageObject(storage, url);
    if (!removed.ok) {
      await admin.from('menu_items').update(previous).eq('id', id).eq('restaurant_id', restaurantId);
      await rollbackUploads();
      return { error: 'cleanup_failed', message: removed.message, status: 500 };
    }
  }

  await invalidateCustomerMenuCatalog(restaurantId);
  return { item: data as MenuItem };
}

