import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { isRestaurantFeatureEnabled } from '@mesa/shared';
import {
  guestOrderStopToApiJson,
  normalizeGuestOrderStopConfig,
  resolveGuestOrderStop,
  type GuestOrderStopConfig,
  type GuestOrderStopDecision,
} from '@/lib/guest-order-stop';
import { parseRestaurantTimeZone } from '@/lib/zoned-time';

export type GuestOrderStopBlockPayload = {
  error: 'guest_order_stopped';
  stop_at: string;
  hours_label: string;
};

/**
 * Sole server check for guest dine-in open-table append / sushi submit.
 * Skips staff waiter_flow and takeaway sessions (caller must pass those).
 */
export async function evaluateGuestOrderStopForRestaurant(
  admin: SupabaseClient,
  restaurantId: string,
  now: Date = new Date(),
): Promise<GuestOrderStopDecision & { config: GuestOrderStopConfig }> {
  const { data } = await admin
    .from('restaurants')
    .select('feature_flags, business_hours, guest_order_stop, timezone')
    .eq('id', restaurantId)
    .maybeSingle();

  const config = normalizeGuestOrderStopConfig(data?.guest_order_stop);
  const enabled = isRestaurantFeatureEnabled(data?.feature_flags, 'guest_order_stop_enabled');
  const decision = resolveGuestOrderStop({
    enabled,
    config,
    businessHours: data?.business_hours,
    timeZone: parseRestaurantTimeZone(data?.timezone),
    now,
  });
  return { ...decision, config };
}

export function guestOrderStopBlockResponse(decision: {
  stopAt: string;
  hoursLabel: string;
}): GuestOrderStopBlockPayload {
  return {
    error: 'guest_order_stopped',
    stop_at: decision.stopAt,
    hours_label: decision.hoursLabel,
  };
}

export function guestOrderStopSettingsFromRow(row: {
  guest_order_stop?: unknown;
} | null | undefined): ReturnType<typeof guestOrderStopToApiJson> {
  return guestOrderStopToApiJson(normalizeGuestOrderStopConfig(row?.guest_order_stop));
}
