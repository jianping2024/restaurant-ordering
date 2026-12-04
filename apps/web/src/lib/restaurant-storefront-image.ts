import type { AuthorizedRestaurantId } from '@/lib/permissions/authorized-restaurant-id';
import imageCompression from 'browser-image-compression';
import {
  extensionForImageMime,
  MENU_IMAGE_ACCEPT,
  resolveMenuImageDisplayUrl,
} from './menu-image';

export const STOREFRONT_IMAGE_ACCEPT = MENU_IMAGE_ACCEPT;
export const STOREFRONT_IMAGE_MAX_BYTES = 1048576;

/** Sole guest default cover when `restaurants.cover_url` is empty (public static). */
export const DEFAULT_STOREFRONT_COVER_URL = '/storefront/default-cover.jpg';

const STOREFRONT_DEFAULT_COVER_MOTION_CLASS = 'mesa-storefront-default-cover';

/** Sole cover display URL: uploaded public ref, else default asset. */
export function resolveStorefrontCoverUrl(coverUrl: string | null | undefined): string {
  const uploaded = resolveMenuImageDisplayUrl(coverUrl);
  return uploaded || DEFAULT_STOREFRONT_COVER_URL;
}

/** Sole default-cover motion gate: animate only the static default cover, never custom uploads. */
export function storefrontDefaultCoverMotionClass(displayUrl: string | null | undefined): string {
  return displayUrl === DEFAULT_STOREFRONT_COVER_URL ? STOREFRONT_DEFAULT_COVER_MOTION_CLASS : '';
}

const TARGET_MB = 0.95;
const COVER_MAX_DIMENSION = 1600;
const LOGO_MAX_DIMENSION = 512;

export type StorefrontImageKind = 'cover' | 'logo';

export function storefrontImageObjectPath(
  restaurantId: AuthorizedRestaurantId,
  kind: StorefrontImageKind,
  mime: string,
  objectKey: string,
): string {
  const key = objectKey.trim();
  if (!key) throw new Error('storefront_image_object_key_empty');
  return `${restaurantId}/storefront/${kind}-${key}.${extensionForImageMime(mime)}`;
}

/** Client preprocess before storefront cover/logo upload (sole compress path). */
export async function compressStorefrontImageFile(
  file: File,
  kind: StorefrontImageKind,
): Promise<File> {
  if (file.size > STOREFRONT_IMAGE_MAX_BYTES * 8) {
    throw new Error('image_too_large');
  }
  const maxWidthOrHeight = kind === 'cover' ? COVER_MAX_DIMENSION : LOGO_MAX_DIMENSION;
  const compressed = await imageCompression(file, {
    maxSizeMB: TARGET_MB,
    maxWidthOrHeight,
    useWebWorker: true,
    fileType: file.type === 'image/png' ? 'image/png' : 'image/jpeg',
  });
  if (compressed.size > STOREFRONT_IMAGE_MAX_BYTES) {
    throw new Error('image_too_large');
  }
  return compressed;
}
