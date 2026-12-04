/**
 * Sole storage adapter for menu media objects: dish photos, list thumbs, dish motion
 * videos and storefront cover/logo. One provider per deployment, chosen by env
 * `MENU_MEDIA_STORAGE`:
 *
 * - unset / `supabase` — Supabase Storage bucket `menu-images` (local dev + on-prem store hosts)
 * - `r2` — Cloudflare R2 over the S3 API, public via `R2_PUBLIC_BASE_URL` (cloud SaaS)
 *
 * Server-only (Node). Import via `@mesa/shared/menu-media-storage` — never from client code.
 */
import * as S3 from '@aws-sdk/client-s3';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  menuMediaKeyFromPublicRef,
  toMenuImagePublicRef,
  type MenuImageSupabaseRefOptions,
} from './menu-image-public-ref';

/** Supabase Storage bucket name (also the logical media namespace on R2). */
export const MENU_MEDIA_BUCKET = 'menu-images';

/**
 * Sole cache lifetime for every menu media object: three years. Safe because each upload
 * gets a new random key, so a replaced file is a new URL and a cached copy never goes stale.
 */
export const MENU_MEDIA_CACHE_MAX_AGE_SECONDS = 94_608_000;

export type MenuMediaStorageProvider = 'supabase' | 'r2';

type Env = Record<string, string | undefined>;

export type MenuMediaR2Config = {
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  publicBase: string;
};

const R2_ENV_KEYS = [
  'R2_ENDPOINT',
  'R2_ACCESS_KEY_ID',
  'R2_SECRET_ACCESS_KEY',
  'R2_BUCKET',
  'R2_PUBLIC_BASE_URL',
] as const;

/** Sole provider switch. Unknown values fail loudly (never silently fall back). */
export function menuMediaStorageProvider(env: Env = process.env): MenuMediaStorageProvider {
  const raw = (env.MENU_MEDIA_STORAGE ?? '').trim().toLowerCase();
  if (!raw || raw === 'supabase') return 'supabase';
  if (raw === 'r2') return 'r2';
  throw new Error(`menu_media_storage_invalid:${raw}`);
}

export function readMenuMediaR2Config(env: Env = process.env): MenuMediaR2Config {
  const missing = R2_ENV_KEYS.filter((key) => !env[key]?.trim());
  if (missing.length > 0) {
    throw new Error(`menu_media_r2_env_missing:${missing.join(',')}`);
  }
  return {
    endpoint: env.R2_ENDPOINT!.trim(),
    accessKeyId: env.R2_ACCESS_KEY_ID!.trim(),
    secretAccessKey: env.R2_SECRET_ACCESS_KEY!.trim(),
    bucket: env.R2_BUCKET!.trim(),
    publicBase: env.R2_PUBLIC_BASE_URL!.trim().replace(/\/+$/, ''),
  };
}

export type MenuMediaObject = { body: Uint8Array; contentType: string };

export interface MenuMediaStorage {
  readonly provider: MenuMediaStorageProvider;
  /** Persisted DB ref for `key` on this deployment. */
  publicRef(key: string): string;
  /**
   * Object key behind a persisted ref (this deployment's shape, or a legacy Supabase ref);
   * null when the ref is not a menu media object (empty, emoji, foreign URL).
   */
  keyFromPublicRef(ref: string | null | undefined): string | null;
  /** Create one object (keys are unique per upload; never overwrites in place). */
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  /** Read one object; null when it does not exist. */
  get(key: string): Promise<MenuMediaObject | null>;
  /** Delete objects; keys that are already gone are fine. */
  remove(keys: readonly string[]): Promise<void>;
  /** Every object key under `prefix` (recursive; `''` = whole namespace). */
  list(prefix: string): Promise<string[]>;
}

export type CreateMenuMediaStorageInput = {
  /** Service-role client (Supabase provider). Unused by R2 but always available server-side. */
  admin: SupabaseClient;
  /** Supabase ref shape; needed only to call `publicRef` on the Supabase provider. */
  supabasePublicRef?: MenuImageSupabaseRefOptions;
  env?: Env;
  /** Force a provider (migration / copy tools build both sides from one env). */
  provider?: MenuMediaStorageProvider;
};

export function createMenuMediaStorage(input: CreateMenuMediaStorageInput): MenuMediaStorage {
  const env = input.env ?? process.env;
  const provider = input.provider ?? menuMediaStorageProvider(env);
  if (provider === 'r2') return createR2MenuMediaStorage(readMenuMediaR2Config(env));
  return createSupabaseMenuMediaStorage(input.admin, input.supabasePublicRef);
}

function errorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return String(error);
}

function isNotFoundText(message: string): boolean {
  const m = message.toLowerCase();
  return m.includes('not found') || m.includes('not_found') || m.includes('does not exist');
}

function normalizePrefix(prefix: string): string {
  return prefix.replace(/^\/+|\/+$/g, '');
}

function createSupabaseMenuMediaStorage(
  admin: SupabaseClient,
  refOptions: MenuImageSupabaseRefOptions | undefined,
): MenuMediaStorage {
  const bucket = () => admin.storage.from(MENU_MEDIA_BUCKET);
  return {
    provider: 'supabase',
    publicRef(key) {
      if (!refOptions) throw new Error('menu_media_public_ref_unconfigured');
      return toMenuImagePublicRef(key, refOptions);
    },
    keyFromPublicRef(ref) {
      return menuMediaKeyFromPublicRef(ref);
    },
    async put(key, body, contentType) {
      const { error } = await bucket().upload(key, body, {
        upsert: false,
        contentType,
        cacheControl: String(MENU_MEDIA_CACHE_MAX_AGE_SECONDS),
      });
      if (error) throw new Error(error.message);
    },
    async get(key) {
      const { data, error } = await bucket().download(key);
      if (error) {
        const message = errorText(error);
        const status = (error as { status?: number; statusCode?: string | number }).status;
        if (status === 404 || isNotFoundText(message)) return null;
        throw new Error(message);
      }
      if (!data) return null;
      return { body: new Uint8Array(await data.arrayBuffer()), contentType: data.type };
    },
    async remove(keys) {
      if (keys.length === 0) return;
      const { error } = await bucket().remove([...keys]);
      if (error && !isNotFoundText(error.message)) throw new Error(error.message);
    },
    async list(prefix) {
      const keys: string[] = [];
      const walk = async (folder: string) => {
        const pageSize = 1000;
        for (let offset = 0; ; offset += pageSize) {
          const { data, error } = await bucket().list(folder, { limit: pageSize, offset });
          if (error) throw new Error(error.message);
          const entries = data ?? [];
          for (const entry of entries) {
            if (!entry.name) continue;
            const path = folder ? `${folder}/${entry.name}` : entry.name;
            // Supabase lists folders as entries without an object id.
            if (entry.id == null) await walk(path);
            else keys.push(path);
          }
          if (entries.length < pageSize) break;
        }
      };
      await walk(normalizePrefix(prefix));
      return keys;
    },
  };
}

type S3Module = typeof S3;

function createR2MenuMediaStorage(config: MenuMediaR2Config): MenuMediaStorage {
  let client: Promise<{ s3: InstanceType<S3Module['S3Client']>; mod: S3Module }> | null = null;
  const s3 = () =>
    (client ??= Promise.resolve(S3).then((mod: S3Module) => ({
      mod,
      s3: new mod.S3Client({
        region: 'auto',
        endpoint: config.endpoint,
        // R2 and S3-compatible test servers (MinIO) both accept path-style requests.
        forcePathStyle: true,
        credentials: {
          accessKeyId: config.accessKeyId,
          secretAccessKey: config.secretAccessKey,
        },
      }),
    })));

  return {
    provider: 'r2',
    publicRef(key) {
      return toMenuImagePublicRef(key, { r2PublicBase: config.publicBase });
    },
    keyFromPublicRef(ref) {
      return menuMediaKeyFromPublicRef(ref, config.publicBase);
    },
    async put(key, body, contentType) {
      const { s3: c, mod } = await s3();
      await c.send(
        new mod.PutObjectCommand({
          Bucket: config.bucket,
          Key: key,
          Body: body,
          ContentType: contentType,
          CacheControl: `public, max-age=${MENU_MEDIA_CACHE_MAX_AGE_SECONDS}, immutable`,
        }),
      );
    },
    async get(key) {
      const { s3: c, mod } = await s3();
      try {
        const res = await c.send(new mod.GetObjectCommand({ Bucket: config.bucket, Key: key }));
        if (!res.Body) return null;
        return {
          body: await res.Body.transformToByteArray(),
          contentType: res.ContentType ?? 'application/octet-stream',
        };
      } catch (error) {
        const meta = (error as { name?: string; $metadata?: { httpStatusCode?: number } }) ?? {};
        if (meta.name === 'NoSuchKey' || meta.$metadata?.httpStatusCode === 404) return null;
        throw error;
      }
    },
    async remove(keys) {
      const { s3: c, mod } = await s3();
      for (let i = 0; i < keys.length; i += 1000) {
        const chunk = keys.slice(i, i + 1000);
        const res = await c.send(
          new mod.DeleteObjectsCommand({
            Bucket: config.bucket,
            Delete: { Objects: chunk.map((Key) => ({ Key })), Quiet: true },
          }),
        );
        const failed = (res.Errors ?? []).filter((e) => e.Code !== 'NoSuchKey');
        if (failed.length > 0) {
          throw new Error(`menu_media_r2_delete_failed:${failed.map((e) => `${e.Key}:${e.Code}`).join(',')}`);
        }
      }
    },
    async list(prefix) {
      const { s3: c, mod } = await s3();
      const folder = normalizePrefix(prefix);
      const keys: string[] = [];
      let token: string | undefined;
      do {
        const res = await c.send(
          new mod.ListObjectsV2Command({
            Bucket: config.bucket,
            Prefix: folder ? `${folder}/` : undefined,
            ContinuationToken: token,
          }),
        );
        for (const obj of res.Contents ?? []) if (obj.Key) keys.push(obj.Key);
        token = res.IsTruncated ? res.NextContinuationToken : undefined;
      } while (token);
      return keys;
    },
  };
}
