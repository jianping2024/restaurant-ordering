#!/usr/bin/env node
/**
 * Cloud menu media move between Supabase Storage (`menu-images`) and Cloudflare R2.
 * Sole migration tool for `MENU_MEDIA_STORAGE` flips; both sides go through
 * `@mesa/shared/menu-media-storage` (no direct bucket calls here).
 *
 * Steps per restaurant: copy every object referenced by the 6 media columns
 *   menu_items.image_url / list_image_url / video_url / rail_video_url
 *   restaurants.cover_url / logo_url
 * → verify the copy (size match) → rewrite the column to the target public ref
 * → bump the guest catalog version (menu_catalog_version + menu_catalog_signals).
 * Idempotent: rows already on the target are skipped. Source objects are NOT deleted.
 *
 * Usage (env file needs NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, R2_*):
 *   npx tsx scripts/menu-media-r2-migrate.mjs --env .env.cloud [--restaurant-id <uuid>] [--dry-run]
 *   npx tsx scripts/menu-media-r2-migrate.mjs --env .env.cloud --reverse   # R2 → Supabase
 *
 * Order (runbook docs/menu-media-r2.zh.md): run while app still on Supabase → set
 * MENU_MEDIA_STORAGE=r2 + redeploy → run again (catches uploads made in between).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { menuImageSameOriginEnabled, menuMediaKeyFromPublicRef } from '@mesa/shared';
import { createMenuMediaStorage } from '@mesa/shared/menu-media-storage';

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const dryRun = args.includes('--dry-run');
const reverse = args.includes('--reverse');
const envPath = flag('--env');
const onlyRestaurant = flag('--restaurant-id');
if (!envPath) {
  console.error('usage: --env <file> [--restaurant-id <uuid>] [--dry-run] [--reverse]');
  process.exit(2);
}

function loadEnv(path) {
  const env = {};
  for (const line of readFileSync(resolve(process.cwd(), path), 'utf8').split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].trim().replace(/^["']|["']$/g, '');
  }
  env.SUPABASE_SERVICE_ROLE_KEY ||= env.SERVICE_ROLE_KEY;
  env.NEXT_PUBLIC_SUPABASE_URL ||= env.API_URL;
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error(`Missing NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY in ${path}`);
  }
  return env;
}

const env = loadEnv(envPath);
const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const supabaseStorage = createMenuMediaStorage({
  admin,
  env,
  provider: 'supabase',
  supabasePublicRef: {
    sameOrigin: menuImageSameOriginEnabled(env),
    publishedOrigin: (env.SUPABASE_PUBLIC_URL || env.NEXT_PUBLIC_SUPABASE_URL).trim(),
  },
});
const r2Storage = createMenuMediaStorage({ admin, env, provider: 'r2' });
const source = reverse ? r2Storage : supabaseStorage;
const target = reverse ? supabaseStorage : r2Storage;

const ITEM_COLUMNS = ['image_url', 'list_image_url', 'video_url', 'rail_video_url'];
const RESTAURANT_COLUMNS = ['cover_url', 'logo_url'];

const totals = { copied: 0, reused: 0, rewritten: 0, foreign: 0, missing: 0, failed: 0 };
/** key → target public ref (one copy per object even when several columns share it). */
const copiedKeys = new Map();

/** Strict side of a ref (the R2 adapter also reads legacy Supabase refs, so ask each shape). */
function refSide(value) {
  if (menuMediaKeyFromPublicRef(value)) return 'supabase';
  if (menuMediaKeyFromPublicRef(value, env.R2_PUBLIC_BASE_URL)) return 'r2';
  return null;
}

async function moveRef(ref) {
  const value = typeof ref === 'string' ? ref.trim() : '';
  if (!value) return null;
  const side = refSide(value);
  if (side === target.provider) return null; // already on target
  const key = side === source.provider ? source.keyFromPublicRef(value) : null;
  if (!key) {
    totals.foreign += 1; // emoji-only / external URL — leave as is
    return null;
  }
  if (copiedKeys.has(key)) {
    totals.reused += 1;
    return copiedKeys.get(key);
  }
  const object = await source.get(key);
  if (!object) {
    totals.missing += 1;
    console.warn(`  missing on source: ${key}`);
    return null;
  }
  if (!dryRun) {
    await target.put(key, object.body, object.contentType || 'application/octet-stream');
    const check = await target.get(key);
    if (!check || check.body.byteLength !== object.body.byteLength) {
      throw new Error(`verify_failed ${key}`);
    }
  }
  totals.copied += 1;
  const next = target.publicRef(key);
  copiedKeys.set(key, next);
  return next;
}

async function rewriteRow(table, row, columns) {
  const patch = {};
  for (const column of columns) {
    try {
      const next = await moveRef(row[column]);
      if (next) patch[column] = next;
    } catch (error) {
      totals.failed += 1;
      console.error(`  ${table}.${column} ${row.id}: ${error instanceof Error ? error.message : error}`);
    }
  }
  if (Object.keys(patch).length === 0) return false;
  if (!dryRun) {
    // Optimistic guard: only rewrite while the column still holds the value we copied.
    let query = admin.from(table).update(patch).eq('id', row.id);
    for (const column of Object.keys(patch)) query = query.eq(column, row[column]);
    const { error } = await query;
    if (error) throw new Error(`${table} ${row.id}: ${error.message}`);
  }
  totals.rewritten += Object.keys(patch).length;
  return true;
}

async function bumpCatalog(restaurantId) {
  const { data, error } = await admin
    .from('restaurants')
    .select('menu_catalog_version')
    .eq('id', restaurantId)
    .single();
  if (error) throw new Error(error.message);
  const next = Number(data?.menu_catalog_version ?? 0) + 1;
  await admin.from('restaurants').update({ menu_catalog_version: next }).eq('id', restaurantId);
  await admin.from('menu_catalog_signals').upsert(
    { restaurant_id: restaurantId, version: next, bumped_at: new Date().toISOString() },
    { onConflict: 'restaurant_id' },
  );
}

async function main() {
  console.log(
    `${reverse ? 'R2 → Supabase' : 'Supabase → R2'}${dryRun ? ' (dry-run)' : ''}${
      onlyRestaurant ? ` restaurant=${onlyRestaurant}` : ''
    }`,
  );
  let restaurantsQuery = admin
    .from('restaurants')
    .select(['id', 'slug', ...RESTAURANT_COLUMNS].join(', '))
    .order('id');
  if (onlyRestaurant) restaurantsQuery = restaurantsQuery.eq('id', onlyRestaurant);
  const { data: restaurants, error } = await restaurantsQuery;
  if (error) throw new Error(error.message);

  for (const restaurant of restaurants ?? []) {
    let changed = await rewriteRow('restaurants', restaurant, RESTAURANT_COLUMNS);
    for (let offset = 0; ; offset += 500) {
      const { data: items, error: itemsError } = await admin
        .from('menu_items')
        .select(['id', ...ITEM_COLUMNS].join(', '))
        .eq('restaurant_id', restaurant.id)
        .order('id')
        .range(offset, offset + 499);
      if (itemsError) throw new Error(itemsError.message);
      for (const item of items ?? []) {
        if (await rewriteRow('menu_items', item, ITEM_COLUMNS)) changed = true;
      }
      if (!items || items.length < 500) break;
    }
    if (changed && !dryRun) await bumpCatalog(restaurant.id);
    if (changed) console.log(`  ${restaurant.slug}: updated`);
  }
  console.log(JSON.stringify(totals));
  if (totals.failed > 0) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
