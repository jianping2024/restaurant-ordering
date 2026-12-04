import 'server-only';
import type { AuthorizedRestaurantId } from '@/lib/permissions/authorized-restaurant-id';

import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { MenuMediaStorage } from '@mesa/shared/menu-media-storage';
import { MENU_IMAGE_MAX_BYTES } from '@/lib/menu-image';
import { menuMediaStorage } from '@/lib/menu-media-storage-server';
import {
  STOREFRONT_IMAGE_MAX_BYTES,
  storefrontImageObjectPath,
  type StorefrontImageKind,
} from '@/lib/restaurant-storefront-image';

const ALLOWED_IMAGE_MIME = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

const COLUMN_BY_KIND: Record<StorefrontImageKind, 'cover_url' | 'logo_url'> = {
  cover: 'cover_url',
  logo: 'logo_url',
};

export type StorefrontImageMutationError = {
  error: string;
  message?: string;
  status: number;
};

export type StorefrontImageMutationOk = {
  kind: StorefrontImageKind;
  url: string | null;
};

async function removeStorefrontImageObject(
  storage: MenuMediaStorage,
  publicUrl: string | null | undefined,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const key = storage.keyFromPublicRef(publicUrl);
  if (!key) return { ok: true };
  try {
    await storage.remove([key]);
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

/** Sole write path: cover_url / logo_url via menu-images storefront objects. */
export async function setRestaurantStorefrontImage(
  admin: SupabaseClient,
  restaurantId: AuthorizedRestaurantId,
  kind: StorefrontImageKind,
  file: File | null,
  stripImage: boolean,
): Promise<StorefrontImageMutationOk | StorefrontImageMutationError> {
  const column = COLUMN_BY_KIND[kind];

  const { data: existing, error: loadErr } = await admin
    .from('restaurants')
    .select(column)
    .eq('id', restaurantId)
    .maybeSingle();
  if (loadErr || !existing) {
    return { error: 'query_failed', message: loadErr?.message, status: 500 };
  }

  const previousUrl =
    typeof (existing as Record<string, unknown>)[column] === 'string' &&
    String((existing as Record<string, unknown>)[column]).trim()
      ? String((existing as Record<string, unknown>)[column]).trim()
      : null;

  const storage = menuMediaStorage(admin);
  let nextUrl: string | null | undefined;
  let uploadedPath: string | null = null;

  if (stripImage && !file) {
    nextUrl = null;
  } else if (file) {
    const maxBytes = Math.min(STOREFRONT_IMAGE_MAX_BYTES, MENU_IMAGE_MAX_BYTES);
    if (!ALLOWED_IMAGE_MIME.has(file.type) || file.size > maxBytes) {
      return { error: 'invalid_image', status: 400 };
    }
    const path = storefrontImageObjectPath(restaurantId, kind, file.type, randomUUID());
    try {
      await storage.put(path, new Uint8Array(await file.arrayBuffer()), file.type);
    } catch (error) {
      return {
        error: 'upload_failed',
        message: error instanceof Error ? error.message : String(error),
        status: 500,
      };
    }
    uploadedPath = path;
    nextUrl = storage.publicRef(path);
  }

  if (nextUrl === undefined) {
    return { kind, url: previousUrl };
  }

  const { error: updateErr } = await admin
    .from('restaurants')
    .update({ [column]: nextUrl })
    .eq('id', restaurantId);
  if (updateErr) {
    if (uploadedPath) {
      await storage.remove([uploadedPath]).catch(() => undefined);
    }
    return { error: 'update_failed', message: updateErr.message, status: 500 };
  }

  if (previousUrl && previousUrl !== nextUrl) {
    const removed = await removeStorefrontImageObject(storage, previousUrl);
    if (!removed.ok) {
      await admin.from('restaurants').update({ [column]: previousUrl }).eq('id', restaurantId);
      if (uploadedPath) {
        await storage.remove([uploadedPath]).catch(() => undefined);
      }
      return { error: 'cleanup_failed', message: removed.message, status: 500 };
    }
  }

  return { kind, url: nextUrl };
}
