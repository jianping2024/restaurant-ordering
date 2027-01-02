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

type WalletTierTheme = {
  tierLabel: 'MEMBER' | 'GOLD' | 'PLATINUM' | 'BLACK';
  nextLabel: string;
  stamps: number;
  backgroundColor: string;
  foregroundColor: string;
  labelColor: string;
  bgStart: string;
  bgEnd: string;
  glow: string;
  accent: string;
  barStart: string;
  barEnd: string;
  markFill: boolean;
};

function resolveWalletTier(visitCount: number): WalletTierTheme {
  const safeVisits = Math.max(0, visitCount);
  const stamps = safeVisits > 0 && safeVisits % 10 === 0 ? 10 : safeVisits % 10;
  const remaining = 10 - stamps;

  if (safeVisits >= 30) {
    return {
      tierLabel: 'BLACK',
      nextLabel: stamps === 10 ? '10 / 10 MAX' : 'MAX TIER',
      stamps,
      backgroundColor: 'rgb(12, 12, 14)',
      foregroundColor: 'rgb(248, 245, 238)',
      labelColor: 'rgb(229, 195, 123)',
      bgStart: '#181510',
      bgEnd: '#0b0b0d',
      glow: 'rgba(229, 195, 123, 0.24)',
      accent: '#e5c37b',
      barStart: '#d7b163',
      barEnd: '#f5dfa8',
      markFill: true,
    };
  }
  if (safeVisits >= 20) {
    return {
      tierLabel: 'PLATINUM',
      nextLabel: stamps === 10 ? 'PLATINUM UNLOCKED' : `${remaining} TO BLACK`,
      stamps,
      backgroundColor: 'rgb(25, 28, 34)',
      foregroundColor: 'rgb(245, 247, 251)',
      labelColor: 'rgb(207, 217, 232)',
      bgStart: '#2b3038',
      bgEnd: '#14171c',
      glow: 'rgba(207, 217, 232, 0.26)',
      accent: '#cfd9e8',
      barStart: '#b8c6dc',
      barEnd: '#edf2fa',
      markFill: true,
    };
  }
  if (safeVisits >= 10) {
    return {
      tierLabel: 'GOLD',
      nextLabel: stamps === 10 ? 'GOLD UNLOCKED' : `${remaining} TO PLATINUM`,
      stamps,
      backgroundColor: 'rgb(27, 22, 16)',
      foregroundColor: 'rgb(251, 247, 239)',
      labelColor: 'rgb(229, 195, 123)',
      bgStart: '#2c2317',
      bgEnd: '#14100b',
      glow: 'rgba(229, 195, 123, 0.26)',
      accent: '#e5c37b',
      barStart: '#d7b163',
      barEnd: '#f0d89d',
      markFill: true,
    };
  }
  return {
    tierLabel: 'MEMBER',
    nextLabel: `${remaining} TO GOLD`,
    stamps,
    backgroundColor: 'rgb(17, 17, 19)',
    foregroundColor: 'rgb(245, 245, 247)',
    labelColor: 'rgb(214, 184, 118)',
    bgStart: '#1d1d21',
    bgEnd: '#0e0e10',
    glow: 'rgba(229, 195, 123, 0.16)',
    accent: '#e5c37b',
    barStart: '#d7b163',
    barEnd: '#f0d89d',
    markFill: false,
  };
}

async function buildCardIcons(
  logoUrl: string | null,
  tier: WalletTierTheme,
): Promise<{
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
      sharp(sourceBuf).resize(34, 34, { fit: 'cover' }).png().toBuffer(),
      sharp(sourceBuf).resize(68, 68, { fit: 'cover' }).png().toBuffer(),
    ]);
    return { icon, icon2x, logo, logo2x };
  }

  // Pure vector diamond emblem (zero text → never renders tofu □ on Linux/Vercel).
  // Tight square logo canvas keeps full width for `logoText` (store name never truncates).
  const diamond = tier.markFill
    ? `<path d="M29 14L44 29L29 44L14 29Z" fill="${tier.accent}"/>`
    : `<path d="M29 14L44 29L29 44L14 29Z" fill="none" stroke="${tier.accent}" stroke-width="3.2" stroke-linejoin="round"/>`;
  const svgIcon = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="58" height="58" viewBox="0 0 58 58">
      <rect width="58" height="58" rx="14" fill="${tier.bgStart}"/>
      <rect x="1.5" y="1.5" width="55" height="55" rx="12.5" fill="none" stroke="${tier.accent}" stroke-opacity="0.38" stroke-width="2"/>
      ${diamond}
    </svg>`,
  );
  const [icon, icon2x, logo, logo2x] = await Promise.all([
    sharp(svgIcon).resize(29, 29).png().toBuffer(),
    sharp(svgIcon).resize(58, 58).png().toBuffer(),
    sharp(svgIcon).resize(34, 34).png().toBuffer(),
    sharp(svgIcon).resize(68, 68).png().toBuffer(),
  ]);
  return { icon, icon2x, logo, logo2x };
}

/**
 * Render the metallic strip banner with a razor-sharp 10-segment progress bar.
 * Pure vector SVG (zero text → crisp on every iPhone, native SF Pro renders numbers on top).
 */
async function buildStripImages(tier: WalletTierTheme): Promise<{
  strip: Buffer;
  strip2x: Buffer;
  strip3x: Buffer;
}> {
  const w = 375;
  const h = 123;
  // Clear the native iOS `primaryFields` label ("STAMPS") on the bottom-left and leave matching right padding.
  const startX = 94;
  const endX = 355;
  const gap = 5;
  const segCount = 10;
  const segW = (endX - startX - gap * (segCount - 1)) / segCount;
  const segY = 98;
  const segH = 5;

  const segments = Array.from({ length: segCount }, (_, i) => {
    const x = startX + i * (segW + gap);
    const active = i < tier.stamps;
    const fill = active ? 'url(#barGrad)' : 'rgba(255,255,255,0.16)';
    return `<rect x="${x.toFixed(1)}" y="${segY}" width="${segW.toFixed(1)}" height="${segH}" rx="2.5" fill="${fill}"/>`;
  }).join('');

  const svg = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w * 3}" height="${h * 3}" viewBox="0 0 ${w} ${h}">
      <defs>
        <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${tier.bgStart}"/>
          <stop offset="100%" stop-color="${tier.bgEnd}"/>
        </linearGradient>
        <radialGradient id="glow" cx="82%" cy="10%" r="72%">
          <stop offset="0%" stop-color="${tier.glow}"/>
          <stop offset="100%" stop-color="rgba(0,0,0,0)"/>
        </radialGradient>
        <linearGradient id="barGrad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0%" stop-color="${tier.barStart}"/>
          <stop offset="100%" stop-color="${tier.barEnd}"/>
        </linearGradient>
      </defs>
      <rect width="${w}" height="${h}" fill="url(#bgGrad)"/>
      <rect width="${w}" height="${h}" fill="url(#glow)"/>
      <line x1="0" y1="0.5" x2="${w}" y2="0.5" stroke="${tier.accent}" stroke-opacity="0.22" stroke-width="1"/>
      <line x1="0" y1="${h - 0.5}" x2="${w}" y2="${h - 0.5}" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>
      ${segments}
    </svg>`,
  );

  const [strip, strip2x, strip3x] = await Promise.all([
    sharp(svg).resize(w, h).png().toBuffer(),
    sharp(svg).resize(w * 2, h * 2).png().toBuffer(),
    sharp(svg).resize(w * 3, h * 3).png().toBuffer(),
  ]);
  return { strip, strip2x, strip3x };
}

function publicPathPrefix(slug: string): string {
  return isOnPremMode() ? '' : `/${encodeURIComponent(slug)}`;
}

async function loadCustomerCardStats(
  admin: SupabaseClient,
  restaurantId: string,
  customerId: string,
): Promise<{ points: number; visitCount: number; couponCount: number }> {
  const [balanceRes, visitsRes, couponsRes] = await Promise.all([
    admin.rpc('customer_loyalty_balance', {
      p_restaurant_id: restaurantId,
      p_customer_id: customerId,
    }),
    admin
      .from('customer_loyalty_ledger')
      .select('id', { count: 'exact', head: true })
      .eq('restaurant_id', restaurantId)
      .eq('customer_id', customerId)
      .in('reason', ['earn_dine_in', 'earn_takeaway']),
    admin
      .from('coupons')
      .select('id', { count: 'exact', head: true })
      .eq('restaurant_id', restaurantId)
      .eq('customer_id', customerId)
      .eq('status', 'issued'),
  ]);

  if (balanceRes.error) throw new Error(`apple_wallet_balance_failed: ${balanceRes.error.message}`);
  if (visitsRes.error) throw new Error(`apple_wallet_visits_failed: ${visitsRes.error.message}`);
  if (couponsRes.error) throw new Error(`apple_wallet_coupons_failed: ${couponsRes.error.message}`);

  return {
    points: Math.max(0, Number(balanceRes.data ?? 0)),
    visitCount: Math.max(0, Number(visitsRes.count ?? 0)),
    couponCount: Math.max(0, Number(couponsRes.count ?? 0)),
  };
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
    loadCustomerCardStats(admin, input.restaurantId, input.customerId),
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

  const tier = resolveWalletTier(stats.visitCount);
  const passJsonObj = {
    formatVersion: 1,
    passTypeIdentifier: publicConfig.passTypeIdentifier,
    teamIdentifier: publicConfig.teamIdentifier,
    serialNumber: input.serialNumber,
    organizationName: store.name,
    description: `${store.name} Member Card`,
    logoText: store.name,
    backgroundColor: tier.backgroundColor,
    foregroundColor: tier.foregroundColor,
    labelColor: tier.labelColor,
    webServiceURL: `${cleanBase}/api/restaurants/${encodeURIComponent(input.slug)}/apple-wallet`,
    authenticationToken: authToken,
    ...(locations ? { locations } : {}),
    ...(input.isRevoked ? { voided: true } : {}),
    storeCard: {
      headerFields: [
        {
          key: 'tier',
          label: tier.nextLabel,
          value: tier.tierLabel,
        },
      ],
      primaryFields: [
        {
          key: 'stamps',
          label: 'STAMPS',
          value: `${tier.stamps} / 10`,
        },
      ],
      secondaryFields: [
        {
          key: 'member_name',
          label: 'MEMBER',
          value: customer.name || store.name,
        },
        {
          key: 'points',
          label: 'POINTS',
          value: String(stats.points),
        },
      ],
      auxiliaryFields: [
        {
          key: 'coupons',
          label: 'COUPONS',
          value: String(stats.couponCount),
        },
        {
          key: 'balance',
          label: 'BALANCE',
          value: '€0.00',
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
  const [icons, strips] = await Promise.all([
    buildCardIcons(store.logo_url, tier),
    buildStripImages(tier),
  ]);

  const files: Record<string, Buffer> = {
    'pass.json': passJsonBuf,
    'icon.png': icons.icon,
    'icon@2x.png': icons.icon2x,
    'logo.png': icons.logo,
    'logo@2x.png': icons.logo2x,
    'strip.png': strips.strip,
    'strip@2x.png': strips.strip2x,
    'strip@3x.png': strips.strip3x,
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
