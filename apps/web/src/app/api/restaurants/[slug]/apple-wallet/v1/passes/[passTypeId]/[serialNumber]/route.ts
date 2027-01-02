import { NextResponse } from 'next/server';
import {
  buildCustomerApplePassBuffer,
  getStoreAppleWalletPublicConfig,
} from '@/lib/customers/apple-wallet-server';
import { sha256Hex } from '@/lib/customers/member-crypto';
import { createAdminClient } from '@/lib/supabase/admin';
import { loadCustomerRestaurantForApi } from '@/lib/customer-restaurant-gate';

export const runtime = 'nodejs';

function parseAppleAuthToken(req: Request): string {
  const raw = req.headers.get('authorization') || '';
  const match = raw.match(/^ApplePass\s+(.+)$/i);
  return match?.[1]?.trim() || '';
}

function resolveOrigin(req: Request): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/$/, '');
  if (configured && /^https?:\/\//i.test(configured)) return configured;
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || 'https';
  const host = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim() || req.headers.get('host') || '';
  if (host) return `${proto}://${host}`;
  return new URL(req.url).origin;
}

/** Apple PassKit Web Service: fetch the latest signed .pkpass for a serialNumber. */
export async function GET(
  req: Request,
  context: { params: { slug: string; passTypeId: string; serialNumber: string } },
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

  const { data: row, error } = await admin
    .from('customer_wallet_passes')
    .select('id, customer_id, apple_serial_number, apple_auth_token_hash, last_synced_at, updated_at, revoked_at')
    .eq('restaurant_id', loaded.restaurant.id)
    .eq('platform', 'apple')
    .eq('apple_serial_number', context.params.serialNumber)
    .maybeSingle();

  if (error) return new NextResponse(null, { status: 500 });
  if (!row) return new NextResponse(null, { status: 404 });
  if (!row.apple_auth_token_hash || row.apple_auth_token_hash !== sha256Hex(token)) {
    return new NextResponse(null, { status: 401 });
  }

  const modifiedIso = (row.last_synced_at || row.updated_at) as string;
  const modifiedDate = new Date(modifiedIso);
  const ifModifiedSince = req.headers.get('if-modified-since');
  if (ifModifiedSince) {
    const reqTime = Date.parse(ifModifiedSince);
    if (Number.isFinite(reqTime) && Math.floor(modifiedDate.getTime() / 1000) <= Math.floor(reqTime / 1000)) {
      return new NextResponse(null, { status: 304 });
    }
  }

  try {
    const buffer = await buildCustomerApplePassBuffer(admin, {
      restaurantId: loaded.restaurant.id,
      slug: loaded.restaurant.slug,
      passId: row.id as string,
      customerId: row.customer_id as string,
      serialNumber: row.apple_serial_number as string,
      baseUrl: resolveOrigin(req),
      isRevoked: Boolean(row.revoked_at),
    });
    return new NextResponse(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'content-type': 'application/vnd.apple.pkpass',
        'last-modified': modifiedDate.toUTCString(),
        'cache-control': 'no-store',
      },
    });
  } catch {
    return new NextResponse(null, { status: 502 });
  }
}
