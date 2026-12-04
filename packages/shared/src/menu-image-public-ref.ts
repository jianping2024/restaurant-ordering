/**
 * Sole formatter for `menu_items.image_url` public refs (Storage object → persisted string).
 *
 * Mode B same-origin + local CLI HTTP Storage: root-relative so LAN vs public host both work.
 * Cloud: absolute URL under the published Supabase origin (`https://*.supabase.co`).
 */

/**
 * Mode B browser same-origin flag (`NEXT_PUBLIC_MESA_SUPABASE_SAME_ORIGIN`).
 *
 * Default (no `env` arg): reads `process.env.NEXT_PUBLIC_MESA_SUPABASE_SAME_ORIGIN`
 * via a **direct** property access so Next.js can inline it into the client bundle.
 * Do **not** pass the whole `process.env` object into this helper — nested
 * `env.NEXT_PUBLIC_*` reads are not inlined, and the browser then falls back to a
 * baked LAN `NEXT_PUBLIC_SUPABASE_URL` (HTTPS page → Mixed Content on `ws://`).
 *
 * Pass an `env` object only in tests / Node scripts.
 */
export function menuImageSameOriginEnabled(
  env?: NodeJS.ProcessEnv | Record<string, string | undefined>,
): boolean {
  const raw =
    env !== undefined
      ? env.NEXT_PUBLIC_MESA_SUPABASE_SAME_ORIGIN
      : process.env.NEXT_PUBLIC_MESA_SUPABASE_SAME_ORIGIN;
  const v = (raw || '').trim().toLowerCase();
  return v === '1' || v === 'true' || v === 'yes';
}

/**
 * Sole detector: published Supabase origin is local/on-prem HTTP Storage
 * (loopback, docker host, or RFC1918) — not cloud HTTPS.
 * Menu image refs for these origins persist root-relative (same as Mode B).
 */
export function isLocalHttpMenuImageOrigin(publishedOrigin: string): boolean {
  let url: URL;
  try {
    url = new URL(publishedOrigin.trim());
  } catch {
    return false;
  }
  if (url.protocol !== 'http:') return false;
  const host = url.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === 'host.docker.internal'
  ) {
    return true;
  }
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  return false;
}

/** Supabase Storage refs (local dev / on-prem store hosts / legacy cloud rows). */
export type MenuImageSupabaseRefOptions = {
  sameOrigin: boolean;
  /** Required when sameOrigin is false. Trailing slash optional. */
  publishedOrigin: string;
};

/** Cloudflare R2 refs (cloud SaaS): `${r2PublicBase}/${key}`. */
export type MenuImageR2RefOptions = {
  /** Public custom domain of the R2 bucket, e.g. `https://media.farvoo.com`. */
  r2PublicBase: string;
};

export type MenuImagePublicRefOptions = MenuImageSupabaseRefOptions | MenuImageR2RefOptions;

const SUPABASE_MENU_MEDIA_MARKER = '/storage/v1/object/public/menu-images/';

function trimPublicBase(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

/** Persistable public ref for a `menu-images` object key (`{restaurantId}/{itemId}/{uuid}.ext`). */
export function toMenuImagePublicRef(
  objectPath: string,
  options: MenuImagePublicRefOptions,
): string {
  const path = objectPath.replace(/^\/+/, '');
  if (!path) {
    throw new Error('menu_image_object_path_empty');
  }
  if ('r2PublicBase' in options) {
    const r2Base = trimPublicBase(options.r2PublicBase || '');
    if (!r2Base) {
      throw new Error('menu_image_r2_public_base_required');
    }
    return `${r2Base}/${path}`;
  }
  if (options.sameOrigin) {
    return `${SUPABASE_MENU_MEDIA_MARKER}${path}`;
  }
  const base = trimPublicBase(options.publishedOrigin || '');
  if (!base) {
    throw new Error('menu_image_published_origin_required');
  }
  return `${base}${SUPABASE_MENU_MEDIA_MARKER}${path}`;
}

/**
 * Sole parser: object key inside a persisted menu media ref.
 * Accepts Supabase Storage public refs (absolute or root-relative) and, when `r2PublicBase`
 * is given, refs under that R2 public domain. Anything else (emoji, foreign URL) → null.
 */
export function menuMediaKeyFromPublicRef(
  ref: string | null | undefined,
  r2PublicBase?: string | null,
): string | null {
  const value = ref?.trim();
  if (!value) return null;
  let raw: string | null = null;
  const r2Base = r2PublicBase ? trimPublicBase(r2PublicBase) : '';
  if (r2Base && value.startsWith(`${r2Base}/`)) {
    raw = value.slice(r2Base.length + 1);
  } else {
    const at = value.indexOf(SUPABASE_MENU_MEDIA_MARKER);
    if (at >= 0) raw = value.slice(at + SUPABASE_MENU_MEDIA_MARKER.length);
  }
  if (!raw) return null;
  const key = raw.split(/[?#]/, 1)[0] ?? '';
  try {
    return decodeURIComponent(key) || null;
  } catch {
    return key || null;
  }
}
