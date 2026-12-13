import { NextResponse } from 'next/server';
import { isRestaurantSuspended } from '@mesa/shared';
import { isDbMigrationRequiredError } from '@/lib/db-migration-error';
import { createAdminClient } from '@/lib/supabase/admin';
import { requirePermission } from '@/lib/permissions/require';
import type { PermissionKey } from '@/lib/permissions/registry';
import { requireStoreRestaurantId } from '@/lib/restaurant-api-store';
import { isGuestWelcomeLang } from '@/lib/guest-welcome';
import { setRestaurantWelcomePoster } from '@/lib/guest-welcome-server';

export const runtime = 'nodejs';

export async function POST(req: Request, { params }: { params: { slug: string } }) {
  const storeId = await requireStoreRestaurantId(params.slug);
  if (storeId instanceof NextResponse) return storeId;
  const permission: PermissionKey = 'settings.profile.manage';
  const auth = await requirePermission(permission, storeId);
  if (auth instanceof NextResponse) return auth;

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: 'invalid_form' }, { status: 400 });
  }

  const langRaw = form.get('lang');
  if (!isGuestWelcomeLang(langRaw)) {
    return NextResponse.json({ error: 'invalid_lang' }, { status: 400 });
  }

  const stripImage = form.get('strip_image') === '1';
  const fileEntry = form.get('file');
  const file = fileEntry instanceof File && fileEntry.size > 0 ? fileEntry : null;
  if (!stripImage && !file) {
    return NextResponse.json({ error: 'image_required' }, { status: 400 });
  }

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return NextResponse.json({ error: 'server_misconfigured' }, { status: 503 });
  }

  const { data: restaurantRow, error: suspendedErr } = await admin
    .from('restaurants')
    .select('suspended_at')
    .eq('id', auth.restaurantId)
    .maybeSingle();
  if (suspendedErr || !restaurantRow) {
    return NextResponse.json({ error: 'query_failed' }, { status: 500 });
  }
  if (isRestaurantSuspended(restaurantRow.suspended_at)) {
    return NextResponse.json({ error: 'restaurant_suspended' }, { status: 403 });
  }

  const result = await setRestaurantWelcomePoster(
    admin,
    auth.restaurantId,
    langRaw,
    file,
    stripImage,
  );
  if ('error' in result) {
    if (isDbMigrationRequiredError({ message: result.message })) {
      return NextResponse.json({ error: 'migration_required' }, { status: 503 });
    }
    return NextResponse.json(
      { error: result.error, message: result.message },
      { status: result.status },
    );
  }

  return NextResponse.json({
    ok: true,
    lang: result.lang,
    url: result.url,
    config: result.config,
  });
}
