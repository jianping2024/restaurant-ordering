import { NextResponse } from 'next/server';
import { getStoreAppleWalletPublicConfig } from '@/lib/customers/apple-wallet-server';
import { sha256Hex } from '@/lib/customers/member-crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import { loadCustomerRestaurantForApi } from '@/lib/customer-restaurant-gate';

export const runtime = 'nodejs';

function parseAppleAuthToken(req: Request): string {
  const raw = req.headers.get('authorization') || '';
  const match = raw.match(/^ApplePass\s+(.+)$/i);
  return match?.[1]?.trim() || '';
}

/** Apple PassKit Web Service: register a device to receive update pushes for a pass. */
export async function POST(
  req: Request,
  context: { params: { slug: string; deviceId: string; passTypeId: string; serialNumber: string } },
) {
  const token = parseAppleAuthToken(req);
  if (!token) return new NextResponse(null, { status: 401 });

  const pub = await getStoreAppleWalletPublicConfig();
  if (!pub || pub.passTypeIdentifier !== context.params.passTypeId) {
    return new NextResponse(null, { status: 404 });
  }

  let pushToken = '';
  try {
    const body = (await req.json()) as { pushToken?: unknown };
    pushToken = typeof body?.pushToken === 'string' ? body.pushToken.trim() : '';
  } catch {
    return new NextResponse(null, { status: 400 });
  }
  if (!pushToken || !/^[A-Fa-f0-9]+$/.test(pushToken)) {
    return new NextResponse(null, { status: 400 });
  }

  const admin = createAdminClient();
  const loaded = await loadCustomerRestaurantForApi(admin, context.params.slug);
  if (!loaded.ok) return new NextResponse(null, { status: 404 });

  const { data, error } = await admin.rpc('register_apple_pass_device', {
    p_restaurant_id: loaded.restaurant.id,
    p_serial_number: context.params.serialNumber,
    p_auth_token_hash: sha256Hex(token),
    p_device_id: context.params.deviceId,
    p_push_token: pushToken,
  });
  if (error) return new NextResponse(null, { status: 500 });
  if (data === 'unauthorized') return new NextResponse(null, { status: 401 });
  if (data === 'not_found') return new NextResponse(null, { status: 404 });
  return new NextResponse(null, { status: data === 'created' ? 201 : 200 });
}

/** Apple PassKit Web Service: unregister a device from a pass. */
export async function DELETE(
  req: Request,
  context: { params: { slug: string; deviceId: string; passTypeId: string; serialNumber: string } },
) {
  const token = parseAppleAuthToken(req);
  if (!token) return new NextResponse(null, { status: 401 });

  const pub = await getStoreAppleWalletPublicConfig();
  if (!pub || pub.passTypeIdentifier !== context.params.passTypeId) {
    return new NextResponse(null, { status: 404 });
  }

  const admin = createAdminClient();
  const loaded = await loadCustomerRestaurantForApi(admin, context.params.slug);
  if (!loaded.ok) return new NextResponse(null, { status: 404 });

  const { data, error } = await admin.rpc('unregister_apple_pass_device', {
    p_restaurant_id: loaded.restaurant.id,
    p_serial_number: context.params.serialNumber,
    p_auth_token_hash: sha256Hex(token),
    p_device_id: context.params.deviceId,
  });
  if (error) return new NextResponse(null, { status: 500 });
  if (data === 'unauthorized') return new NextResponse(null, { status: 401 });
  if (data === 'not_found') return new NextResponse(null, { status: 404 });
  return new NextResponse(null, { status: 200 });
}
