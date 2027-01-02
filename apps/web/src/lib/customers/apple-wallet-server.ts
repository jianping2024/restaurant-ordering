import 'server-only';

import { createHash, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import JSZip from 'jszip';
import sharp from 'sharp';
import {
  getAppleWalletPublicConfig,
  getAppleWalletSigningConfig,
  sendAppleWalletPushNotifications,
  signAppleWalletManifest,
  type AppleWalletPublicConfig,
} from '@mesa/shared/apple-wallet';
import {
  loadStoreCustomerKey,
  memberAppleAuthToken,
  memberPassToken,
  sha256Hex,
} from '@/lib/customers/member-crypto';
import { loadPlatformLicenseConfig } from '@/lib/license-platform-config';

/**
 * Sole server module for building, signing, serving, and refreshing Apple Wallet (.pkpass) cards.
 * - Cloud stores sign and push directly via `@mesa/shared/apple-wallet` env vars.
 * - On-prem stores relay manifest signing and empty APNs pushes to Central Ops (zero私钥下发).
 */

const PUBLIC_CONFIG_CACHE_TTL_MS = 5 * 60 * 1000;
let opsPublicCache: { expiresAt: number; value: AppleWalletPublicConfig | null } | null = null;

function sha1Hex(buf: Buffer): string {
  return createHash('sha1').update(buf).digest('hex');
}

function isOnPremMode(): boolean {
  return process.env.MESA_RUNTIME_MODE?.trim() === 'on-prem';
}

export async function getStoreAppleWalletPublicConfig(): Promise<AppleWalletPublicConfig | null> {
  const local = getAppleWalletPublicConfig();
  if (local) return local;

  const platform = loadPlatformLicenseConfig();
  if (!platform) return null;

  if (opsPublicCache && Date.now() < opsPublicCache.expiresAt) {
    return opsPublicCache.value;
  }

  try {
    const res = await fetch(`${platform.platformUrl}/api/platform/apple-wallet/sign`, {
      method: 'GET',
      headers: { authorization: `Bearer ${platform.checkinCredential}` },
      cache: 'no-store',
    });
    if (!res.ok) {
      opsPublicCache = { expiresAt: Date.now() + 30_000, value: null };
      return null;
    }
    const json = (await res.json()) as {
      configured?: boolean;
      passTypeIdentifier?: string;
      teamIdentifier?: string;
    };
    const value =
      json.configured && json.passTypeIdentifier && json.teamIdentifier
        ? { passTypeIdentifier: json.passTypeIdentifier, teamIdentifier: json.teamIdentifier }
        : null;
    opsPublicCache = { expiresAt: Date.now() + PUBLIC_CONFIG_CACHE_TTL_MS, value };
    return value;
  } catch {
    opsPublicCache = { expiresAt: Date.now() + 30_000, value: null };
    return null;
  }
}

export async function isStoreAppleWalletAvailable(): Promise<boolean> {
  return (await getStoreAppleWalletPublicConfig()) !== null;
}

async function signManifest(manifestJson: string): Promise<Buffer> {
  const localConfig = getAppleWalletSigningConfig();
  if (localConfig) {
    return signAppleWalletManifest(manifestJson, localConfig);
  }
  const platform = loadPlatformLicenseConfig();
  if (!platform) {
    throw new Error('apple_wallet_not_configured');
  }
  const res = await fetch(`${platform.platformUrl}/api/platform/apple-wallet/sign`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${platform.checkinCredential}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ manifestJson }),
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`apple_wallet_relay_sign_failed_${res.status}`);
  }
  const json = (await res.json()) as { signatureBase64?: string };
  if (!json.signatureBase64) {
    throw new Error('apple_wallet_relay_missing_signature');
  }
  return Buffer.from(json.signatureBase64, 'base64');
}

async function pushTokens(tokens: string[]): Promise<void> {
  if (tokens.length === 0) return;
  const localConfig = getAppleWalletSigningConfig();
  if (localConfig) {
    await sendAppleWalletPushNotifications(tokens, localConfig);
    return;
  }
  const platform = loadPlatformLicenseConfig();
  if (!platform) return;
  await fetch(`${platform.platformUrl}/api/platform/apple-wallet/push`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${platform.checkinCredential}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ tokens }),
    cache: 'no-store',
  });
}

async function buildCardIcons(storeName: string, logoUrl: string | null): Promise<{
  icon: Buffer;
  icon2x: Buffer;
  logo: Buffer;
  logo2x: Buffer;
}> {
  let sourceBuf: Buffer | null = null;
  if (logoUrl && /^https?:\/\//i.test(logoUrl)) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const res = await fetch(logoUrl, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const arr = Buffer.from(await res.arrayBuffer());
        if (arr.byteLength > 0 && arr.byteLength <= 2 * 1024 * 1024) {
          sourceBuf = arr;
        }
      }
    } catch {
      sourceBuf = null;
    }
  }

  if (sourceBuf) {
    const [icon, icon2x, logo, logo2x] = await Promise.all([
      sharp(sourceBuf).resize(29, 29, { fit: 'cover' }).png().toBuffer(),
      sharp(sourceBuf).resize(58, 58, { fit: 'cover' }).png().toBuffer(),
      sharp(sourceBuf).resize(160, 50, { fit: 'contain', background: { r: 24, g: 24, b: 27, alpha: 0 } }).png().toBuffer(),
      sharp(sourceBuf).resize(320, 100, { fit: 'contain', background: { r: 24, g: 24, b: 27, alpha: 0 } }).png().toBuffer(),
    ]);
    return { icon, icon2x, logo, logo2x };
  }

  const initial = (storeName.trim().slice(0, 1) || 'M').toUpperCase();
  const safeInitial = initial.replace(/[<>&"']/g, 'M');
  const svgIcon = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="58" height="58" viewBox="0 0 58 58">
      <rect width="58" height="58" rx="12" fill="#18181b"/>
      <text x="50%" y="54%" dominant-baseline="middle" text-anchor="middle" fill="#c9a24b" font-family="sans-serif" font-size="30" font-weight="700">${safeInitial}</text>
    </svg>`,
  );
  const svgLogo = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="50" viewBox="0 0 160 50">
      <rect width="40" height="40" y="5" rx="9" fill="#c9a24b"/>
      <text x="20" y="27" dominant-baseline="middle" text-anchor="middle" fill="#18181b" font-family="sans-serif" font-size="22" font-weight="700">${safeInitial}</text>
    </svg>`,
  );
  const [icon, icon2x, logo, logo2x] = await Promise.all([
    sharp(svgIcon).resize(29, 29).png().toBuffer(),
    sharp(svgIcon).resize(58, 58).png().toBuffer(),
    sharp(svgLogo).resize(160, 50, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer(),
    sharp(svgLogo).resize(320, 100, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer(),
  ]);
  return { icon, icon2x, logo, logo2x };
}

function publicPathPrefix(slug: string): string {
  return isOnPremMode() ? '' : `/${encodeURIComponent(slug)}`;
}

async function loadCustomerPointsAndCoupons(
  admin: SupabaseClient,
  restaurantId: string,
  customerId: string,
): Promise<{ points: number; couponCount: number }> {
  const [ledgerRes, couponRes] = await Promise.all([
    admin
      .from('customer_loyalty_ledger')
      .select('points_delta')
      .eq('restaurant_id', restaurantId)
      .eq('customer_id', customerId),
    admin
      .from('coupons')
      .select('id', { count: 'exact', head: true })
      .eq('restaurant_id', restaurantId)
      .eq('customer_id', customerId)
      .eq('status', 'issued'),
  ]);

  let points = 0;
  if (!ledgerRes.error && Array.isArray(ledgerRes.data)) {
    for (const row of ledgerRes.data) {
      points += Number((row as { points_delta?: number }).points_delta ?? 0);
    }
  }
  const couponCount = couponRes.error ? 0 : (couponRes.count ?? 0);
  return { points: Math.max(0, points), couponCount };
}

export async function buildCustomerApplePassBuffer(
  admin: SupabaseClient,
  input: {
    restaurantId: string;
    slug: string;
    passId: string;
    customerId: string;
    serialNumber: string;
    baseUrl: string;
    isRevoked: boolean;
  },
): Promise<Buffer> {
  const publicConfig = await getStoreAppleWalletPublicConfig();
  if (!publicConfig) {
    throw new Error('apple_wallet_not_configured');
  }
  const key = await loadStoreCustomerKey(admin, input.restaurantId);
  if (!key) {
    throw new Error('customer_key_unavailable');
  }

  const [restaurantRes, customerRes, stats] = await Promise.all([
    admin
      .from('restaurants')
      .select('name, address, phone, logo_url, geo_latitude, geo_longitude')
      .eq('id', input.restaurantId)
      .single(),
    admin
      .from('customers')
      .select('name, member_code')
      .eq('restaurant_id', input.restaurantId)
      .eq('id', input.customerId)
      .single(),
    loadCustomerPointsAndCoupons(admin, input.restaurantId, input.customerId),
  ]);

  if (restaurantRes.error || !restaurantRes.data) {
    throw new Error('restaurant_missing');
  }
  if (customerRes.error || !customerRes.data) {
    throw new Error('customer_missing');
  }

  const store = restaurantRes.data as {
    name: string;
    address: string | null;
    phone: string | null;
    logo_url: string | null;
    geo_latitude: number | null;
    geo_longitude: number | null;
  };
  const customer = customerRes.data as {
    name: string;
    member_code: string;
  };

  const passToken = memberPassToken(key, input.passId);
  const authToken = memberAppleAuthToken(key, input.passId);
  const cleanBase = input.baseUrl.replace(/\/$/, '');
  const prefix = publicPathPrefix(input.slug);
  const orderUrl = `${cleanBase}${prefix}/order`;
  const reserveUrl = `${cleanBase}${prefix}/reserve`;
  const memberUrl = `${cleanBase}${prefix}/member`;

  const locations =
    typeof store.geo_latitude === 'number' && typeof store.geo_longitude === 'number'
      ? [
          {
            latitude: store.geo_latitude,
            longitude: store.geo_longitude,
            relevantText: store.name,
          },
        ]
      : undefined;

  const backFields: Array<{ key: string; label: string; value: string; attributedValue?: string }> = [
    {
      key: 'member_page',
      label: 'Member Card',
      value: memberUrl,
      attributedValue: `<a href="${memberUrl}">${memberUrl}</a>`,
    },
    {
      key: 'order_online',
      label: 'Order Online',
      value: orderUrl,
      attributedValue: `<a href="${orderUrl}">${orderUrl}</a>`,
    },
    {
      key: 'reserve_table',
      label: 'Reserve a Table',
      value: reserveUrl,
      attributedValue: `<a href="${reserveUrl}">${reserveUrl}</a>`,
    },
  ];
  if (store.address) {
    backFields.push({ key: 'address', label: 'Address', value: store.address });
  }
  if (store.phone) {
    backFields.push({ key: 'phone', label: 'Phone', value: store.phone });
  }

  const passJsonObj = {
    formatVersion: 1,
    passTypeIdentifier: publicConfig.passTypeIdentifier,
    teamIdentifier: publicConfig.teamIdentifier,
    serialNumber: input.serialNumber,
    organizationName: store.name,
    description: `${store.name} Member Card`,
    logoText: store.name,
    backgroundColor: 'rgb(24, 24, 27)',
    foregroundColor: 'rgb(250, 250, 249)',
    labelColor: 'rgb(201, 162, 75)',
    webServiceURL: `${cleanBase}/api/restaurants/${encodeURIComponent(input.slug)}/apple-wallet`,
    authenticationToken: authToken,
    ...(locations ? { locations } : {}),
    ...(input.isRevoked ? { voided: true } : {}),
    storeCard: {
      headerFields: [
        {
          key: 'points',
          label: 'PTS',
          value: String(stats.points),
        },
      ],
      primaryFields: [
        {
          key: 'member_name',
          label: 'MEMBER',
          value: customer.name || store.name,
        },
      ],
      secondaryFields: [
        {
          key: 'coupons',
          label: 'COUPONS',
          value: String(stats.couponCount),
        },
        {
          key: 'member_code',
          label: 'CODE',
          value: customer.member_code,
        },
      ],
      backFields,
    },
    barcodes: [
      {
        format: 'PKBarcodeFormatQR',
        message: passToken,
        messageEncoding: 'iso-8859-1',
        altText: customer.member_code,
      },
    ],
  };

  const passJsonBuf = Buffer.from(JSON.stringify(passJsonObj), 'utf8');
  const icons = await buildCardIcons(store.name, store.logo_url);

  const files: Record<string, Buffer> = {
    'pass.json': passJsonBuf,
    'icon.png': icons.icon,
    'icon@2x.png': icons.icon2x,
    'logo.png': icons.logo,
    'logo@2x.png': icons.logo2x,
  };

  const manifest: Record<string, string> = {};
  for (const [name, buf] of Object.entries(files)) {
    manifest[name] = sha1Hex(buf);
  }
  const manifestJson = JSON.stringify(manifest);
  const signature = await signManifest(manifestJson);

  const zip = new JSZip();
  for (const [name, buf] of Object.entries(files)) {
    zip.file(name, buf);
  }
  zip.file('manifest.json', Buffer.from(manifestJson, 'utf8'));
  zip.file('signature', signature);

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export async function issueCustomerApplePass(
  admin: SupabaseClient,
  input: {
    restaurantId: string;
    customerId: string;
    slug: string;
    baseUrl: string;
  },
): Promise<{ ok: true; buffer: Buffer; serialNumber: string } | { ok: false; status: number; error: string }> {
  if (!(await isStoreAppleWalletAvailable())) {
    return { ok: false, status: 503, error: 'apple_wallet_not_configured' };
  }
  const key = await loadStoreCustomerKey(admin, input.restaurantId);
  if (!key) {
    return { ok: false, status: 503, error: 'customer_key_unavailable' };
  }

  const newPassId = randomUUID();
  const newSerial = randomUUID().replace(/-/g, '').toUpperCase();
  const { data: passId, error } = await admin.rpc('ensure_customer_apple_pass', {
    p_restaurant_id: input.restaurantId,
    p_customer_id: input.customerId,
    p_new_id: newPassId,
    p_new_token_hash: sha256Hex(memberPassToken(key, newPassId)),
    p_new_serial_number: newSerial,
    p_new_auth_token_hash: sha256Hex(memberAppleAuthToken(key, newPassId)),
  });
  if (error || typeof passId !== 'string') {
    return { ok: false, status: 500, error: 'apple_wallet_issue_failed' };
  }

  const { data: row, error: readError } = await admin
    .from('customer_wallet_passes')
    .select('id, apple_serial_number, revoked_at')
    .eq('restaurant_id', input.restaurantId)
    .eq('id', passId)
    .single();
  if (readError || !row || !row.apple_serial_number) {
    return { ok: false, status: 500, error: 'apple_wallet_issue_failed' };
  }

  try {
    const buffer = await buildCustomerApplePassBuffer(admin, {
      restaurantId: input.restaurantId,
      slug: input.slug,
      passId: row.id as string,
      customerId: input.customerId,
      serialNumber: row.apple_serial_number as string,
      baseUrl: input.baseUrl,
      isRevoked: Boolean(row.revoked_at),
    });
    return { ok: true, buffer, serialNumber: row.apple_serial_number as string };
  } catch {
    return { ok: false, status: 502, error: 'apple_wallet_sign_failed' };
  }
}

/**
 * Best-effort refresh signal to a member's registered Apple Wallet passes.
 * Never throws so primary transactions (earn points, redeem coupon, revoke) are never blocked.
 */
export async function notifyCustomerApplePassesUpdated(
  admin: SupabaseClient,
  restaurantId: string,
  customerId: string,
  options?: { includeRevoked?: boolean },
): Promise<void> {
  try {
    const includeRevoked = Boolean(options?.includeRevoked);
    const { data, error } = await admin.rpc('touch_customer_apple_passes', {
      p_restaurant_id: restaurantId,
      p_customer_id: customerId,
      p_include_revoked: includeRevoked,
    });
    if (error || !Array.isArray(data) || data.length === 0) return;

    const passIds: string[] = [];
    const allTokens = new Set<string>();
    for (const row of data as Array<{ pass_id?: string; push_tokens?: string[] }>) {
      if (row.pass_id) passIds.push(row.pass_id);
      if (Array.isArray(row.push_tokens)) {
        for (const t of row.push_tokens) {
          if (typeof t === 'string' && t) allTokens.add(t);
        }
      }
    }
    if (allTokens.size > 0) {
      await pushTokens(Array.from(allTokens));
    }
    if (includeRevoked && passIds.length > 0) {
      await admin.rpc('clear_apple_pass_push_tokens', {
        p_restaurant_id: restaurantId,
        p_pass_ids: passIds,
      });
    }
  } catch (err) {
    console.error('[apple-wallet] push notify failed:', err instanceof Error ? err.message : err);
  }
}
