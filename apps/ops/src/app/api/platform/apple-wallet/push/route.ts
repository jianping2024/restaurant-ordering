import { NextResponse } from 'next/server';
import {
  getAppleWalletSigningConfig,
  sanitizePushTokens,
  sendAppleWalletPushNotifications,
} from '@mesa/shared/apple-wallet';
import { authenticateOnPremInstallation } from '@/lib/license-control';
import { createAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';

/**
 * On-prem store -> Central Ops APNs push relay for Apple Wallet pass refreshes.
 * Sends empty push pings only; devices pull updated pass contents directly from the store.
 */
export async function POST(req: Request) {
  const authHeader = req.headers.get('authorization') || '';
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const admin = createAdminClient();
  const auth = await authenticateOnPremInstallation(admin, bearer);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error, detail: auth.detail }, { status: auth.status });
  }

  const { data: restaurant, error } = await admin
    .from('restaurants')
    .select('id, suspended_at')
    .eq('id', auth.restaurantId)
    .maybeSingle();
  if (error || !restaurant) {
    return NextResponse.json({ error: 'restaurant_missing' }, { status: 404 });
  }
  if (restaurant.suspended_at) {
    return NextResponse.json({ error: 'restaurant_suspended' }, { status: 403 });
  }

  const config = getAppleWalletSigningConfig();
  if (!config) {
    return NextResponse.json({ error: 'apple_wallet_not_configured' }, { status: 503 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
  const tokens = sanitizePushTokens(
    body && typeof body === 'object' ? (body as { tokens?: unknown }).tokens : null,
  );
  if (tokens.length === 0) {
    return NextResponse.json({ ok: true, sent: 0, failed: 0, goneTokens: [] });
  }

  try {
    const result = await sendAppleWalletPushNotifications(tokens, config);
    return NextResponse.json({ ok: true, ...result });
  } catch {
    return NextResponse.json({ error: 'apple_wallet_push_failed' }, { status: 502 });
  }
}
