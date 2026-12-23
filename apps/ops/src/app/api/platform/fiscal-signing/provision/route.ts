import { NextResponse } from 'next/server';
import { pullFiscalSigningProvision } from '@mesa/shared';
import { authenticateOnPremInstallation } from '@/lib/license-control';
import { createAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * On-prem store -> Central Ops fiscal wrapped product-key pull.
 * Auth = Bearer check-in credential (sole store identity, same as check-in / email relay).
 */
export async function GET(req: Request) {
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

  const deviceId = new URL(req.url).searchParams.get('device_id')?.trim() || '';
  if (!UUID_RE.test(deviceId)) {
    return NextResponse.json({ error: 'invalid_device_id' }, { status: 400 });
  }

  const result = await pullFiscalSigningProvision(admin, {
    restaurantId: auth.restaurantId,
    deviceId,
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({
    installation_id: result.installationId,
    signing_key_version: result.signingKeyVersion,
    product_public_key_pem: result.productPublicKeyPem,
    wrapped_private_key: result.wrappedPrivateKey,
  });
}
