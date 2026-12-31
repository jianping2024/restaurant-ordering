import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { unstable_noStore as noStore } from 'next/cache';
import { isRestaurantSuspended } from '@mesa/shared';
import {
  emptyGuestOrderingNotice,
  normalizeGuestOrderingNotice,
} from '@/lib/guest-ordering-notice';
import { normalizeGuestWelcomeConfig } from '@/lib/guest-welcome';
import { reconcileRestaurantLicense } from '@/lib/license-materialize';
import { DEPENDENCY_UNAVAILABLE } from '@/lib/dependency-unavailable';
import type { CustomerRestaurantRow } from '@/lib/customer-session-context';
import { mintPublicRestaurantId } from '@/lib/permissions/authorized-restaurant-id';
import { parseRestaurantTimeZone } from '@/lib/zoned-time';

type AdminClient = SupabaseClient;

export type CustomerRestaurantGateResult =
  | { kind: 'found'; restaurant: CustomerRestaurantRow }
  | { kind: 'not_found' }
  | { kind: 'suspended'; name: string; reason: string | null };

/**
 * Guest/menu boundary: reconcile then sole suspended_at gate.
 * Throws when the read fails: `not_found` only ever means the store does not exist.
 */
export async function loadCustomerRestaurantGate(
  admin: AdminClient,
  slug: string,
): Promise<CustomerRestaurantGateResult> {
  noStore();

  const { data, error } = await admin
    .from('restaurants')
    .select(
      'id, name, slug, logo_url, cover_url, address, phone, geo_latitude, geo_longitude, order_radius_meters, feature_flags, order_cooldown_seconds, buffet_service_mode, timezone, business_hours, guest_order_stop, storefront_intro, guest_ordering_notice, guest_welcome_config, sushi_round_ordering_enabled, sushi_per_person_per_round_cap, sushi_round_confirm_timeout_seconds, sushi_round_cooldown_seconds, sushi_menu_vegetarian_filter_enabled, sushi_menu_allergen_filter_enabled, suspended_at, suspension_reason',
    )
    .eq('slug', slug)
    .maybeSingle();

  if (error) throw new Error(`customer restaurant read failed: ${error.message}`);
  if (!data) return { kind: 'not_found' };

  const suspension = await reconcileRestaurantLicense(admin, data.id as string, {
    checkIn: false,
  });
  const suspendedAt = suspension?.suspended_at ?? (data.suspended_at as string | null);
  const suspensionReason =
    suspension?.suspension_reason ?? ((data.suspension_reason as string | null) ?? null);

  if (isRestaurantSuspended(suspendedAt)) {
    return {
      kind: 'suspended',
      name: data.name as string,
      reason: suspensionReason,
    };
  }

  return {
    kind: 'found',
    restaurant: {
      id: mintPublicRestaurantId(data.id as string),
      name: data.name as string,
      slug: data.slug as string,
      logo_url: data.logo_url as string | null | undefined,
      cover_url: data.cover_url as string | null | undefined,
      address: data.address as string | null | undefined,
      phone: data.phone as string | null | undefined,
      geo_latitude: data.geo_latitude as number | null | undefined,
      geo_longitude: data.geo_longitude as number | null | undefined,
      timezone: parseRestaurantTimeZone(data.timezone),
      business_hours: data.business_hours,
      guest_order_stop: data.guest_order_stop,
      storefront_intro: data.storefront_intro,
      order_radius_meters: data.order_radius_meters as number | null | undefined,
      feature_flags: data.feature_flags as Record<string, boolean> | null | undefined,
      order_cooldown_seconds: data.order_cooldown_seconds as number | null | undefined,
      buffet_service_mode: data.buffet_service_mode as string | null | undefined,
      guest_ordering_notice: normalizeGuestOrderingNotice(
        data.guest_ordering_notice ?? emptyGuestOrderingNotice(),
      ),
      guest_welcome_config: normalizeGuestWelcomeConfig(data.guest_welcome_config),
      sushi_round_ordering_enabled: data.sushi_round_ordering_enabled as boolean | null | undefined,
      sushi_per_person_per_round_cap: data.sushi_per_person_per_round_cap as
        | number
        | null
        | undefined,
      sushi_round_confirm_timeout_seconds: data.sushi_round_confirm_timeout_seconds as
        | number
        | null
        | undefined,
      sushi_round_cooldown_seconds: data.sushi_round_cooldown_seconds as number | null | undefined,
      sushi_menu_vegetarian_filter_enabled: data.sushi_menu_vegetarian_filter_enabled as
        | boolean
        | null
        | undefined,
      sushi_menu_allergen_filter_enabled: data.sushi_menu_allergen_filter_enabled as
        | boolean
        | null
        | undefined,
    },
  };
}

/** API helper: 404 when missing, 403 when suspended, 503 when the read failed. */
export async function loadCustomerRestaurantForApi(
  admin: AdminClient,
  slug: string,
): Promise<
  | { ok: true; restaurant: CustomerRestaurantRow }
  | { ok: false; status: number; error: string }
> {
  let gate: CustomerRestaurantGateResult;
  try {
    gate = await loadCustomerRestaurantGate(admin, slug);
  } catch (err) {
    console.error('[customer-restaurant]', err);
    return { ok: false, status: 503, error: DEPENDENCY_UNAVAILABLE };
  }
  if (gate.kind === 'not_found') {
    return { ok: false, status: 404, error: 'restaurant_not_found' };
  }
  if (gate.kind === 'suspended') {
    return { ok: false, status: 403, error: 'restaurant_suspended' };
  }
  return { ok: true, restaurant: gate.restaurant };
}
