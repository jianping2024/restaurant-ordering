#!/usr/bin/env node
/**
 * One-shot / store backfill: menu_items.list_image_url from existing image_url (≤320px).
 * New uploads already write list thumbs in setMenuItemImage — use this only for legacy rows
 * (cloud catch-up or on-prem store after migration).
 *
 * Usage:
 *   node scripts/backfill-menu-list-images.mjs --slug <store-slug>
 *   node scripts/backfill-menu-list-images.mjs --slug <store-slug> --dry-run
 *   node scripts/backfill-menu-list-images.mjs --slug <store-slug> --env .env.local
 *   # on-prem: --env /opt/mesa/current/deploy/on-prem/.env (or copy service role into that env)
 *
 * Requires: NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
 * Resize: ImageMagick `convert` if present, else macOS `sips`.
 */
import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, unlinkSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, extname } from 'node:path';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const BUCKET = 'menu-images';
const LIST_MAX = 320;
const CACHE_CONTROL = '94608000';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const envFile = args.includes('--env') ? args[args.indexOf('--env') + 1] : '.env.local';
const slug = args.includes('--slug') ? args[args.indexOf('--slug') + 1] : null;
const restaurantIdArg = args.includes('--restaurant-id')
  ? args[args.indexOf('--restaurant-id') + 1]
  : null;

if (!slug && !restaurantIdArg) {
  console.error('Need --slug <store-slug> or --restaurant-id <uuid>');
  process.exit(1);
}

function loadEnv(path) {
  const env = { ...process.env };
  for (const line of readFileSync(resolve(process.cwd(), path), 'utf8').split('\n')) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error(`Missing Supabase env in ${path}`);
  }
  return env;
}

function storagePathFromUrl(imageUrl) {
  const marker = `/storage/v1/object/public/${BUCKET}/`;
  const idx = imageUrl.indexOf(marker);
  if (idx === -1) return null;
  return decodeURIComponent(imageUrl.slice(idx + marker.length));
}

function publicUrl(baseUrl, path) {
  return `${baseUrl.replace(/\/$/, '')}/storage/v1/object/public/${BUCKET}/${path}`;
}

function pickExt(contentType, fallbackPath) {
  const fromType = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
  }[contentType?.toLowerCase()];
  if (fromType) return fromType;
  const e = extname(fallbackPath || '').replace('.', '').toLowerCase();
  if (e === 'jpeg') return 'jpg';
  if (['jpg', 'png', 'webp', 'gif'].includes(e)) return e;
  return 'jpg';
}

function resizeToList(inputPath, outputPath) {
  const convert = existsSync('/opt/homebrew/bin/convert')
    ? '/opt/homebrew/bin/convert'
    : existsSync('/usr/local/bin/convert')
      ? '/usr/local/bin/convert'
      : null;
  if (convert) {
    execFileSync(
      convert,
      [inputPath, '-resize', `${LIST_MAX}x${LIST_MAX}>`, '-quality', '82', outputPath],
      { stdio: 'pipe' },
    );
    return;
  }
  if (existsSync('/usr/bin/sips')) {
    execFileSync('/usr/bin/sips', ['-Z', String(LIST_MAX), inputPath, '--out', outputPath], {
      stdio: 'pipe',
    });
    return;
  }
  throw new Error('Need ImageMagick convert or macOS sips to resize');
}

async function main() {
  const env = loadEnv(envFile);
  const admin = createClient(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false },
  });

  let restaurantId = restaurantIdArg;
  let restaurantLabel = restaurantIdArg || '';
  if (slug) {
    const { data: rest, error } = await admin
      .from('restaurants')
      .select('id, name, slug')
      .eq('slug', slug)
      .maybeSingle();
    if (error) throw error;
    if (!rest) throw new Error(`restaurant not found for slug=${slug}`);
    restaurantId = rest.id;
    restaurantLabel = `${rest.name} (${rest.slug})`;
  }

  const { data: items, error: itemErr } = await admin
    .from('menu_items')
    .select('id, name_pt, name_zh, image_url, list_image_url')
    .eq('restaurant_id', restaurantId)
    .not('image_url', 'is', null)
    .order('sort_order')
    .order('created_at');
  if (itemErr) throw itemErr;

  const todo = (items || []).filter(
    (i) => typeof i.image_url === 'string' && i.image_url.trim() && !i.list_image_url?.trim(),
  );
  console.log(
    `${restaurantLabel} id=${restaurantId}: ${items.length} with image_url, ${todo.length} missing list_image_url${dryRun ? ' [dry-run]' : ''}`,
  );

  let ok = 0;
  let fail = 0;
  const workDir = mkdtempSync(join(tmpdir(), 'mesa-list-img-'));

  for (const item of todo) {
    const label = item.name_zh || item.name_pt || item.id;
    try {
      const srcPath = storagePathFromUrl(item.image_url);
      if (!srcPath) throw new Error(`unrecognized image_url: ${item.image_url}`);

      const { data: blob, error: dlErr } = await admin.storage.from(BUCKET).download(srcPath);
      if (dlErr || !blob) throw new Error(dlErr?.message || 'download failed');

      const buf = Buffer.from(await blob.arrayBuffer());
      const contentType = blob.type || 'image/jpeg';
      if (contentType === 'image/gif') {
        // Keep animation: point list at same object (no second file).
        if (!dryRun) {
          const { error: upErr } = await admin
            .from('menu_items')
            .update({ list_image_url: item.image_url.trim() })
            .eq('id', item.id)
            .eq('restaurant_id', restaurantId);
          if (upErr) throw upErr;
        }
        console.log(`ok gif-reuse ${label}`);
        ok += 1;
        continue;
      }

      const inExt = pickExt(contentType, srcPath);
      const inFile = join(workDir, `${item.id}-in.${inExt}`);
      const outFile = join(workDir, `${item.id}-list.${inExt === 'gif' ? 'jpg' : inExt}`);
      writeFileSync(inFile, buf);
      resizeToList(inFile, outFile);
      const outBuf = readFileSync(outFile);
      const outExt = pickExt(contentType, outFile);
      const mime =
        outExt === 'png'
          ? 'image/png'
          : outExt === 'webp'
            ? 'image/webp'
            : outExt === 'gif'
              ? 'image/gif'
              : 'image/jpeg';
      const objectPath = `${restaurantId}/${item.id}/${randomUUID()}-list.${outExt}`;

      if (dryRun) {
        console.log(`dry ${label} → ${objectPath} (${outBuf.length} B)`);
        ok += 1;
        continue;
      }

      const { error: upErr } = await admin.storage.from(BUCKET).upload(objectPath, outBuf, {
        contentType: mime,
        cacheControl: CACHE_CONTROL,
        upsert: false,
      });
      if (upErr) throw upErr;

      const listUrl = publicUrl(env.NEXT_PUBLIC_SUPABASE_URL, objectPath);
      const { error: dbErr } = await admin
        .from('menu_items')
        .update({ list_image_url: listUrl })
        .eq('id', item.id)
        .eq('restaurant_id', restaurantId);
      if (dbErr) {
        await admin.storage.from(BUCKET).remove([objectPath]);
        throw dbErr;
      }
      console.log(`ok ${label} (${outBuf.length} B)`);
      ok += 1;
    } catch (err) {
      fail += 1;
      console.error(`FAIL ${label}:`, err?.message || err);
    }
  }

  try {
    for (const f of ['', '']) void f;
    // best-effort cleanup of temp dir files is OS tmp; leave for reboot
  } catch {
    /* ignore */
  }
  console.log(`done ok=${ok} fail=${fail} workDir=${workDir}`);
  if (fail > 0) process.exit(2);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
