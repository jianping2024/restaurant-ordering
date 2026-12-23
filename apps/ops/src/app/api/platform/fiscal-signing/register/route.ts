import { NextResponse } from 'next/server';
import { registerFiscalSigningDevice } from '@mesa/shared';
import { authenticateOnPremInstallation } from '@/lib/license-control';
import { createAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * On-prem store -> Central Ops fiscal device public key registration.
 * Auth = Bearer check-in credential (sole store identity, same as check-in / email relay).
 */
export async function POST(req: Request) {
  const authHeader = req.headers.get('authorization') || '';
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';

  const admin = createAdminClient();
  const auth = await authenticateOnPremInstallation(admin, bearer);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error, detail: auth.detail }, { status: auth.status });
  }

  const { data: restaurant, error: restError } = await admin
    .from('restaurants')
    .select('id, suspended_at')
    .eq('id', auth.restaurantId)
    .maybeSingle();
  if (restError || !restaurant) {
    return NextResponse.json({ error: 'restaurant_missing' }, { status: 404 });
  }
  if (restaurant.suspended_at) {
    return NextResponse.json({ error: 'restaurant_suspended' }, { status: 403 });
  }

  let body: { device_id?: unknown; device_public_key?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }

  const deviceId = typeof body.device_id === 'string' ? body.device_id.trim() : '';
  if (!UUID_RE.test(deviceId)) {
    return NextResponse.json({ error: 'invalid_device_id' }, { status: 400 });
  }

  const devicePublicKey = typeof body.device_public_key === 'string' ? body.device_public_key : '';
  const result = await registerFiscalSigningDevice(admin, {
    restaurantId: auth.restaurantId,
    deviceId,
    devicePublicKey,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, detail: result.detail },
      { status: result.status },
    );
  }

  return NextResponse.json({
    ok: true,
    installation_id: result.installation.id,
    status: result.installation.status,
  });
}
