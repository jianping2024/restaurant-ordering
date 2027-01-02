import { NextResponse } from 'next/server';
import { getStoreAppleWalletPublicConfig } from '@/lib/customers/apple-wallet-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { loadCustomerRestaurantForApi } from '@/lib/customer-restaurant-gate';

export const runtime = 'nodejs';

/** Apple PassKit Web Service: list serial numbers updated since `passesUpdatedSince`. */
export async function GET(
  req: Request,
  context: { params: { slug: string; deviceId: string; passTypeId: string } },
) {
  const pub = await getStoreAppleWalletPublicConfig();
  if (!pub || pub.passTypeIdentifier !== context.params.passTypeId) {
    return new NextResponse(null, { status: 404 });
  }

  const admin = createAdminClient();
  const loaded = await loadCustomerRestaurantForApi(admin, context.params.slug);
  if (!loaded.ok) return new NextResponse(null, { status: 404 });

  const sinceRaw = new URL(req.url).searchParams.get('passesUpdatedSince');
  const sinceMs = sinceRaw ? Number(sinceRaw) : 0;

  const { data, error } = await admin
    .from('customer_wallet_passes')
    .select('apple_serial_number, apple_push_tokens, last_synced_at, updated_at')
    .eq('restaurant_id', loaded.restaurant.id)
    .eq('platform', 'apple')
    .not('apple_serial_number', 'is', null);

  if (error) return new NextResponse(null, { status: 500 });

  const serialNumbers: string[] = [];
  let maxMs = 0;

  for (const row of (data ?? []) as Array<{
    apple_serial_number: string | null;
    apple_push_tokens: unknown;
    last_synced_at: string | null;
    updated_at: string;
  }>) {
    if (!row.apple_serial_number) continue;
    const tokens = Array.isArray(row.apple_push_tokens) ? row.apple_push_tokens : [];
    const registered = tokens.some(
      (entry) =>
        entry &&
        typeof entry === 'object' &&
        (entry as { device_id?: unknown }).device_id === context.params.deviceId,
    );
    if (!registered) continue;

    const stamp = Date.parse(row.last_synced_at || row.updated_at);
    if (!Number.isFinite(stamp)) continue;
    if (sinceRaw && Number.isFinite(sinceMs) && stamp <= sinceMs) continue;

    serialNumbers.push(row.apple_serial_number);
    if (stamp > maxMs) maxMs = stamp;
  }

  if (serialNumbers.length === 0) {
    return new NextResponse(null, { status: 204 });
  }

  return NextResponse.json({
    lastUpdated: String(maxMs || Date.now()),
    serialNumbers,
  });
}
