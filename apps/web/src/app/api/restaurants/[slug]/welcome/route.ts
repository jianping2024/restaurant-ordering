import { NextResponse } from 'next/server';
import { isRestaurantSuspended } from '@mesa/shared';
import { isDbMigrationRequiredError } from '@/lib/db-migration-error';
import { createAdminClient } from '@/lib/supabase/admin';
import { requirePermission } from '@/lib/permissions/require';
import type { PermissionKey } from '@/lib/permissions/registry';
import { requireStoreRestaurantId } from '@/lib/restaurant-api-store';
import {
  normalizeGuestWelcomeConfig,
  type GuestWelcomeConfig,
} from '@/lib/guest-welcome';

export const runtime = 'nodejs';

export async function PATCH(req: Request, { params }: { params: { slug: string } }) {
  const storeId = await requireStoreRestaurantId(params.slug);
  if (storeId instanceof NextResponse) return storeId;
  const permission: PermissionKey = 'settings.profile.manage';
  const auth = await requirePermission(permission, storeId);
  if (auth instanceof NextResponse) return auth;

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: 'server_misconfigured' }, { status: 503 });
  }

  const { data: existing, error: loadErr } = await admin
    .from('restaurants')
    .select('suspended_at, guest_welcome_config')
    .eq('id', auth.restaurantId)
    .maybeSingle();

  if (loadErr) {
    if (isDbMigrationRequiredError(loadErr)) {
      return NextResponse.json({ error: 'migration_required' }, { status: 503 });
    }
    return NextResponse.json({ error: 'query_failed' }, { status: 500 });
  }
  if (!existing) {
    return NextResponse.json({ error: 'restaurant_not_found' }, { status: 404 });
  }
  if (isRestaurantSuspended(existing.suspended_at)) {
    return NextResponse.json({ error: 'restaurant_suspended' }, { status: 403 });
  }

  const current = normalizeGuestWelcomeConfig(existing.guest_welcome_config);
  const incoming = normalizeGuestWelcomeConfig(body.config ?? body);

  // Poster URLs are mutated exclusively by /welcome-poster so form saves never orphan storage objects.
  const nextConfig: GuestWelcomeConfig = {
    ...incoming,
    poster_urls: current.poster_urls,
    updated_at: new Date().toISOString(),
  };

  const { error: updateErr } = await admin
    .from('restaurants')
    .update({ guest_welcome_config: nextConfig })
    .eq('id', auth.restaurantId);

  if (updateErr) {
    if (isDbMigrationRequiredError(updateErr)) {
      return NextResponse.json({ error: 'migration_required' }, { status: 503 });
    }
    return NextResponse.json({ error: 'update_failed', message: updateErr.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, config: nextConfig });
}
