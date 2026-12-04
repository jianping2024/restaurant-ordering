import sharp from 'sharp';
import { MENU_IMAGE_LIST_MAX_DIMENSION, extensionForImageMime } from '@/lib/menu-image';

/** Sole list-thumb format (small, alpha-safe, decoded by every supported browser). */
export const MENU_IMAGE_LIST_MIME = 'image/webp';

const MENU_IMAGE_LIST_QUALITY = 78;

/** Decode guard for staff uploads / legacy objects (≈ 6300×6300). */
const MENU_IMAGE_MAX_INPUT_PIXELS = 40_000_000;

/**
 * Sole list-thumb generator (server, both upload and backfill): longest edge
 * {@link MENU_IMAGE_LIST_MAX_DIMENSION}, EXIF-orientation applied, metadata stripped.
 * GIF → null: the list ref is the detail ref (animation kept, no second object).
 */
export async function renderMenuImageListVariant(
  input: Uint8Array,
  mime: string,
): Promise<Uint8Array | null> {
  if (mime === 'image/gif') return null;
  const out = await sharp(input, { limitInputPixels: MENU_IMAGE_MAX_INPUT_PIXELS })
    .rotate()
    .resize({
      width: MENU_IMAGE_LIST_MAX_DIMENSION,
      height: MENU_IMAGE_LIST_MAX_DIMENSION,
      fit: 'inside',
      withoutEnlargement: true,
    })
    .webp({ quality: MENU_IMAGE_LIST_QUALITY })
    .toBuffer();
  return new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
}

/** Sole list object key beside its detail key: `<detail key without ext>-list.webp`. */
export function menuImageListObjectKey(detailKey: string): string {
  const base = detailKey.replace(/\.[^./]+$/, '');
  return `${base}-list.${extensionForImageMime(MENU_IMAGE_LIST_MIME)}`;
}
