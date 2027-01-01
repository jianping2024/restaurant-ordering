import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  decideLicenseMaterialize,
  ensurePrintAgentStaff,
  isRestaurantSuspended,
  normalizeBuffetServiceMode,
  normalizeFiscalProfileInput,
  normalizeMaxFiscalTerminalsInput,
  normalizeRestaurantPlan,
  replaceRestaurantProFeatureGrants,
  type DeploymentMode,
  type FiscalProfile,
  type PremiumKey,
} from '@mesa/shared';
import {
  loadPlatformLicenseConfig,
  persistPlatformLicenseConfig,
  storeCustomerKey,
  type PlatformLicenseConfig,
} from '@/lib/license-platform-config';
import { accountPasswordPolicyError } from '@/lib/auth/account-password-policy';
import { checkInOnce } from '@/lib/license-check-in-once';

type LicenseRestaurantRow = {
  id: string;
  deployment_mode: DeploymentMode | string | null;
  suspended_at: string | null;
  suspension_reason: string | null;
  license_valid_until: string | null;
  license_checked_at: string | null;
  license_lease_until: string | null;
  license_lease_token: string | null;
};

function leaseSecret(): string | null {
  // Fail closed: do not use bare MESA_LICENSE_LEASE_SECRET without full check-in config.
  // Otherwise deleting platform.json while leaving lease secret in .env keeps the store open.
  return loadPlatformLicenseConfig()?.leaseSecret || null;
}

const LICENSE_RESTAURANT_SELECT =
  'id, deployment_mode, suspended_at, suspension_reason, license_valid_until, license_checked_at, license_lease_until, license_lease_token';

async function loadLicenseRestaurantRow(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<LicenseRestaurantRow | null> {
  const { data: row, error } = await admin
    .from('restaurants')
    .select(LICENSE_RESTAURANT_SELECT)
    .eq('id', restaurantId)
    .maybeSingle();

  if (error || !row) return null;
  return row as LicenseRestaurantRow;
}

function licenseStateFromRow(row: LicenseRestaurantRow): ReconcileRestaurantLicenseResult {
  return {
    suspended_at: row.suspended_at ?? null,
    suspension_reason: row.suspension_reason ?? null,
    license_valid_until: row.license_valid_until ?? null,
  };
}

/**
 * Apply decideLicenseMaterialize onto restaurants.suspended_at — sole runtime gate writer.
 * Prefer reconcileRestaurantLicense at business boundaries; this stays for sync/claim internals.
 */
export async function applyLicenseMaterialize(
  admin: SupabaseClient,
  restaurantId: string,
  now = new Date(),
  preloadedRow?: LicenseRestaurantRow | null,
): Promise<{ changed: boolean; action: string; state: ReconcileRestaurantLicenseResult | null }> {
  const restaurant = preloadedRow ?? (await loadLicenseRestaurantRow(admin, restaurantId));
  if (!restaurant) return { changed: false, action: 'none', state: null };

  const currentState = licenseStateFromRow(restaurant);
  const mode: DeploymentMode =
    restaurant.deployment_mode === 'on_prem' ? 'on_prem' : 'cloud';

  const decision = decideLicenseMaterialize({
    now,
    restaurantId: restaurant.id,
    currentlySuspended: isRestaurantSuspended(restaurant.suspended_at),
    forceSuspended: false,
    forceReason: restaurant.suspension_reason,
    licenseValidUntil: restaurant.license_valid_until,
    licenseCheckedAt: restaurant.license_checked_at,
    licenseLeaseUntil: restaurant.license_lease_until,
    leaseToken: restaurant.license_lease_token,
    leaseSecret: leaseSecret(),
    deploymentMode: mode,
  });

  if (decision.action === 'none') {
    return { changed: false, action: 'none', state: currentState };
  }

  if (decision.action === 'suspend') {
    if (isRestaurantSuspended(restaurant.suspended_at) && restaurant.suspension_reason === decision.reason) {
      return { changed: false, action: 'suspend', state: currentState };
    }
    const suspendedAt = restaurant.suspended_at || now.toISOString();
    const { error: updateError } = await admin
      .from('restaurants')
      .update({
        suspended_at: suspendedAt,
        suspension_reason: decision.reason,
      })
      .eq('id', restaurantId);
    if (updateError) {
      return { changed: false, action: 'suspend', state: currentState };
    }
    return {
      changed: true,
      action: 'suspend',
      state: {
        suspended_at: suspendedAt,
        suspension_reason: decision.reason,
        license_valid_until: currentState.license_valid_until,
      },
    };
  }

  const { error: updateError } = await admin
    .from('restaurants')
    .update({ suspended_at: null, suspension_reason: null })
    .eq('id', restaurantId);
  if (updateError) {
    return { changed: false, action: 'clear', state: currentState };
  }
  return {
    changed: true,
    action: 'clear',
    state: {
      suspended_at: null,
      suspension_reason: null,
      license_valid_until: currentState.license_valid_until,
    },
  };
}

export type ReconcileRestaurantLicenseResult = {
  suspended_at: string | null;
  suspension_reason: string | null;
  license_valid_until: string | null;
};

/**
 * Sole public orchestrator before isRestaurantSuspended gates (login / order / dashboard).
 * on_prem + checkIn (default true): platform check-in first (one answer is shared for 30 s).
 * cloud, or checkIn:false (hot guest paths): applyLicenseMaterialize only — no platform round-trip.
 * Lifecycle one-shot per request boundary — not interval polling.
 */
export async function reconcileRestaurantLicense(
  admin: SupabaseClient,
  restaurantId: string,
  options?: { checkIn?: boolean },
): Promise<ReconcileRestaurantLicenseResult | null> {
  const wantCheckIn = options?.checkIn !== false;
  const row = await loadLicenseRestaurantRow(admin, restaurantId);
  if (!row) return null;

  let preloadedForMaterialize: LicenseRestaurantRow | null = row;
  if (wantCheckIn && row.deployment_mode === 'on_prem') {
    await checkInOnce(restaurantId, () => syncOnPremLicenseFromPlatform(admin, restaurantId));
    // Platform check-in may have updated license fields; reload once before materializing.
    preloadedForMaterialize = null;
  }

  const result = await applyLicenseMaterialize(admin, restaurantId, new Date(), preloadedForMaterialize);
  return result.state;
}

/**
 * Platform check-in for on-prem: store its answer locally; on failure local values stay.
 * Config: sole loader `loadPlatformLicenseConfig` (file then env).
 */
async function syncOnPremLicenseFromPlatform(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<void> {
  const config = loadPlatformLicenseConfig();
  if (!config) return;

  try {
    const res = await fetch(`${config.platformUrl}/api/platform/license/check-in`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.checkinCredential}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    const json = (await res.json()) as {
      error?: string;
      leaseToken?: string;
      lease?: { server_time: string; lease_until: string; valid_until: string | null };
      licenseValidUntil?: string | null;
      plan?: string | null;
      proValidUntil?: string | null;
      buffetServiceMode?: string | null;
      fiscalProfile?: FiscalProfile | null;
      maxFiscalTerminals?: number;
      featureKeys?: PremiumKey[];
      customerProgramEnabled?: boolean | null;
      customerKey?: string | null;
    };
    if (!res.ok || !json.leaseToken || !json.lease) {
      throw new Error(json.error || 'checkin_failed');
    }

    const fiscalProfile = normalizeFiscalProfileInput(json.fiscalProfile);
    const maxFiscalTerminals = normalizeMaxFiscalTerminalsInput(json.maxFiscalTerminals);

    await admin
      .from('restaurants')
      .update({
        license_valid_until: json.licenseValidUntil ?? json.lease.valid_until,
        license_checked_at: json.lease.server_time,
        license_lease_until: json.lease.lease_until,
        license_lease_token: json.leaseToken,
        buffet_service_mode: normalizeBuffetServiceMode(json.buffetServiceMode),
        plan: normalizeRestaurantPlan(json.plan),
        ...(json.proValidUntil !== undefined ? { pro_valid_until: json.proValidUntil } : {}),
        ...(fiscalProfile !== undefined ? { fiscal_profile: fiscalProfile } : {}),
        ...(maxFiscalTerminals !== undefined ? { max_fiscal_terminals: maxFiscalTerminals } : {}),
      })
      .eq('id', restaurantId);

    await applyCustomerProgramSwitch(admin, restaurantId, json.customerProgramEnabled);
    const grants = await applyPlatformFeatureKeysIfPresent(admin, restaurantId, json.featureKeys);
    if (!grants.ok) throw new Error(grants.detail || grants.error);
    // Last: a full disk or read-only folder must not undo the licence answer above.
    if (typeof json.customerKey === 'string' && json.customerKey) storeCustomerKey(json.customerKey);
  } catch (e) {
    console.error('[license] platform check-in failed:', e instanceof Error ? e.message : e);
  }
}

export type PlatformClaimSnapshot = {
  restaurantId: string;
  name: string;
  slug: string;
  ownerEmail: string;
  printLocale: string;
  countryCode: string;
  /** Platform buffet_service_mode; missing/invalid → classic. */
  buffetServiceMode?: string | null;
  /** Platform fiscal_profile; omit/invalid → leave local value unchanged. */
  fiscalProfile?: FiscalProfile | null;
  /** Platform max_fiscal_terminals; omit/invalid → leave local value unchanged. */
  maxFiscalTerminals?: number;
  checkinCredential: string;
  licenseValidUntil: string | null;
  plan?: string | null;
  proValidUntil?: string | null;
  /** Platform Pro feature grants; omit → leave local grants unchanged. */
  featureKeys?: PremiumKey[];
  /** Ops customer-program switch; omit/null → leave local value unchanged. */
  customerProgramEnabled?: boolean | null;
  suspendedAt: string | null;
  suspensionReason: string | null;
  leaseToken: string;
  lease: { server_time: string; lease_until: string; valid_until: string | null };
};

export type ApplyOnPremClaimResult =
  | { ok: true; restaurantId: string; ownerEmail: string; slug: string }
  | { ok: false; error: string; status: number; detail?: string };

/** Apply platform featureKeys when present; old platforms omit them → leave local grants. */
async function applyPlatformFeatureKeysIfPresent(
  admin: SupabaseClient,
  restaurantId: string,
  featureKeys: unknown,
): Promise<{ ok: true } | { ok: false; error: string; detail?: string }> {
  if (!Array.isArray(featureKeys)) return { ok: true };
  const replaced = await replaceRestaurantProFeatureGrants(admin, restaurantId, featureKeys);
  if (!replaced.ok) {
    return { ok: false, error: replaced.error, detail: replaced.detail };
  }
  return { ok: true };
}

/**
 * Store copy of the Ops customer-program switch. Its own write, and a failure is only logged:
 * the licence lease must never depend on it.
 */
async function applyCustomerProgramSwitch(
  admin: SupabaseClient,
  restaurantId: string,
  enabled: unknown,
): Promise<void> {
  if (typeof enabled !== 'boolean') return;
  const { error } = await admin
    .from('restaurants')
    .update({ customer_program_enabled: enabled })
    .eq('id', restaurantId);
  if (error) console.error('[license] customer program switch not applied:', error.message);
}

/**
 * Sole local apply-claim: same restaurantId as platform, local Auth owner, persist platform config.
 * If the restaurant was already claimed locally (owner_id set), rebind license lease + config
 * and reset the owner password — used when host `license-state/platform.json` was lost.
 */
export async function applyOnPremClaim(
  admin: SupabaseClient,
  input: {
    snapshot: PlatformClaimSnapshot;
    ownerPassword: string;
    platformConfig: PlatformLicenseConfig;
  },
): Promise<ApplyOnPremClaimResult> {
  const password = input.ownerPassword || '';
  const passwordError = accountPasswordPolicyError(password);
  if (passwordError) {
    return { ok: false, error: passwordError, status: 400 };
  }

  const snap = input.snapshot;
  const restaurantId = snap.restaurantId;
  if (!restaurantId || !snap.ownerEmail || !snap.slug || !snap.name) {
    return { ok: false, error: 'invalid_claim_snapshot', status: 400 };
  }

  const { data: existing, error: existingError } = await admin
    .from('restaurants')
    .select('id, owner_id, owner_email, deployment_mode')
    .eq('id', restaurantId)
    .maybeSingle();

  if (existingError) {
    return { ok: false, error: 'fetch_failed', status: 500, detail: existingError.message };
  }

  const fiscalProfile = normalizeFiscalProfileInput(snap.fiscalProfile);
  const maxFiscalTerminals = normalizeMaxFiscalTerminalsInput(snap.maxFiscalTerminals);

  const licensePatch = {
    name: snap.name,
    slug: snap.slug,
    owner_email: snap.ownerEmail,
    print_locale: snap.printLocale || 'pt',
    country_code: snap.countryCode || 'PT',
    buffet_service_mode: normalizeBuffetServiceMode(snap.buffetServiceMode),
    deployment_mode: 'on_prem' as const,
    license_valid_until: snap.licenseValidUntil,
    license_checked_at: snap.lease.server_time,
    license_lease_until: snap.lease.lease_until,
    license_lease_token: snap.leaseToken,
    suspended_at: snap.suspendedAt,
    suspension_reason: snap.suspensionReason,
    // Always stamp plan — never rely on column DEFAULT (stale 'free' broke /setup claim).
    plan: normalizeRestaurantPlan(snap.plan),
    ...(snap.proValidUntil !== undefined ? { pro_valid_until: snap.proValidUntil } : {}),
    ...(fiscalProfile !== undefined ? { fiscal_profile: fiscalProfile } : {}),
    ...(maxFiscalTerminals !== undefined ? { max_fiscal_terminals: maxFiscalTerminals } : {}),
  };

  // Rebind: restaurant already claimed locally — refresh lease/config, sync owner email & reset password.
  if (existing?.owner_id) {
    const { error: pwdError } = await admin.auth.admin.updateUserById(existing.owner_id, {
      password,
      email: snap.ownerEmail,
      email_confirm: true,
    });
    if (pwdError) {
      return { ok: false, error: 'password_update_failed', status: 400, detail: pwdError.message };
    }

    const { print_locale: _ignoredPrintLocale, ...rebindPatch } = licensePatch;
    void _ignoredPrintLocale;
    const { error: updateError } = await admin
      .from('restaurants')
      .update(rebindPatch)
      .eq('id', restaurantId);
    if (updateError) {
      return { ok: false, error: 'restaurant_update_failed', status: 500, detail: updateError.message };
    }

    try {
      persistPlatformLicenseConfig(input.platformConfig);
    } catch (e) {
      return {
        ok: false,
        error: 'config_persist_failed',
        status: 500,
        detail: e instanceof Error ? e.message : String(e),
      };
    }

    await applyCustomerProgramSwitch(admin, restaurantId, snap.customerProgramEnabled);
    const grants = await applyPlatformFeatureKeysIfPresent(admin, restaurantId, snap.featureKeys);
    if (!grants.ok) {
      return { ok: false, error: 'grants_sync_failed', status: 500, detail: grants.detail };
    }

    await applyLicenseMaterialize(admin, restaurantId);
    return { ok: true, restaurantId, ownerEmail: snap.ownerEmail, slug: snap.slug };
  }

  const { data: userData, error: createUserError } = await admin.auth.admin.createUser({
    email: snap.ownerEmail,
    password,
    email_confirm: true,
  });
  if (createUserError || !userData.user) {
    const msg = createUserError?.message || '';
    if (msg.toLowerCase().includes('already') || msg.toLowerCase().includes('registered')) {
      return { ok: false, error: 'email_exists', status: 409, detail: msg };
    }
    return { ok: false, error: 'create_user_failed', status: 400, detail: msg };
  }
  const ownerId = userData.user.id;

  const restaurantPatch = {
    owner_id: ownerId,
    ...licensePatch,
  };

  if (existing) {
    const { error: updateError } = await admin
      .from('restaurants')
      .update(restaurantPatch)
      .eq('id', restaurantId);
    if (updateError) {
      await admin.auth.admin.deleteUser(ownerId);
      return { ok: false, error: 'restaurant_update_failed', status: 500, detail: updateError.message };
    }
  } else {
    const { error: insertError } = await admin.from('restaurants').insert({
      id: restaurantId,
      ...restaurantPatch,
    });
    if (insertError) {
      await admin.auth.admin.deleteUser(ownerId);
      return { ok: false, error: 'restaurant_insert_failed', status: 500, detail: insertError.message };
    }
  }

  const ensure = await ensurePrintAgentStaff(admin, {
    restaurantId,
    restaurantSlug: snap.slug,
  });
  if (!ensure.ok) {
    // Non-fatal; print can be repaired later.
  }

  try {
    persistPlatformLicenseConfig(input.platformConfig);
  } catch (e) {
    await admin.from('restaurants').update({ owner_id: null }).eq('id', restaurantId);
    await admin.auth.admin.deleteUser(ownerId);
    return {
      ok: false,
      error: 'config_persist_failed',
      status: 500,
      detail: e instanceof Error ? e.message : String(e),
    };
  }

  await applyCustomerProgramSwitch(admin, restaurantId, snap.customerProgramEnabled);
  const grants = await applyPlatformFeatureKeysIfPresent(admin, restaurantId, snap.featureKeys);
  if (!grants.ok) {
    return { ok: false, error: 'grants_sync_failed', status: 500, detail: grants.detail };
  }

  await applyLicenseMaterialize(admin, restaurantId);
  return { ok: true, restaurantId, ownerEmail: snap.ownerEmail, slug: snap.slug };
}
