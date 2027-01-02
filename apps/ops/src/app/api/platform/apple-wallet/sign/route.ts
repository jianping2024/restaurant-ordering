import { NextResponse } from 'next/server';
import {
  getAppleWalletPublicConfig,
  getAppleWalletSigningConfig,
  signAppleWalletManifest,
} from '@mesa/shared/apple-wallet';
import { authenticateOnPremInstallation } from '@/lib/license-control';
import { createAdminClient } from '@/lib/supabase/admin';

export const runtime = 'nodejs';

const MAX_MANIFEST_BYTES = 64 * 1024;

async function authorizeStore(req: Request) {
  const authHeader = req.headers.get('authorization') || '';
  const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const admin = createAdminClient();
  const auth = await authenticateOnPremInstallation(admin, bearer);
  if (!auth.ok) {
    return {
      ok: false as const,
      response: NextResponse.json({ error: auth.error, detail: auth.detail }, { status: auth.status }),
    };
  }
  const { data: restaurant, error } = await admin
    .from('restaurants')
    .select('id, suspended_at')
    .eq('id', auth.restaurantId)
    .maybeSingle();
  if (error || !restaurant) {
    return {
      ok: false as const,
      response: NextResponse.json({ error: 'restaurant_missing' }, { status: 404 }),
    };
  }
  if (restaurant.suspended_at) {
    return {
      ok: false as const,
      response: NextResponse.json({ error: 'restaurant_suspended' }, { status: 403 }),
    };
  }
  return { ok: true as const };
}

/** Public capability check (no secrets) for on-prem stores. */
export async function GET(req: Request) {
  const gate = await authorizeStore(req);
  if (!gate.ok) return gate.response;
  const pub = getAppleWalletPublicConfig();
  if (!pub) return NextResponse.json({ configured: false });
  return NextResponse.json({
    configured: true,
    passTypeIdentifier: pub.passTypeIdentifier,
    teamIdentifier: pub.teamIdentifier,
  });
}

/**
 * On-prem store -> Central Ops Apple Wallet manifest signing relay.
 * Signs ONLY the manifest SHA hash JSON and returns detached DER bytes. Never persists pass data.
 */
export async function POST(req: Request) {
  const gate = await authorizeStore(req);
  if (!gate.ok) return gate.response;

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
  const manifestJson =
    body && typeof body === 'object' && typeof (body as { manifestJson?: unknown }).manifestJson === 'string'
      ? (body as { manifestJson: string }).manifestJson
      : '';
  if (!manifestJson || Buffer.byteLength(manifestJson, 'utf8') > MAX_MANIFEST_BYTES) {
    return NextResponse.json({ error: 'invalid_manifest' }, { status: 400 });
  }
  try {
    JSON.parse(manifestJson);
  } catch {
    return NextResponse.json({ error: 'invalid_manifest_json' }, { status: 400 });
  }

  try {
    const signature = signAppleWalletManifest(manifestJson, config);
    return NextResponse.json({
      ok: true,
      signatureBase64: signature.toString('base64'),
      passTypeIdentifier: config.passTypeIdentifier,
      teamIdentifier: config.teamIdentifier,
    });
  } catch {
    return NextResponse.json({ error: 'apple_wallet_sign_failed' }, { status: 500 });
  }
}
