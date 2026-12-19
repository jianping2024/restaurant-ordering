import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { isRestaurantSuspended, type PremiumKey } from '@mesa/shared';
import { loadOwnerDashboardAuditActor } from '@/lib/audit/load-owner-dashboard-actor';
import { loadStaffAuditActor } from '@/lib/audit/resolve-actor';
import { dashboardAccessPrincipal } from '@/lib/dashboard-access';
import { getDashboardAccess } from '@/lib/dashboard-access-cached';
import { resolveDashboardCapabilityAccess } from '@/lib/dashboard-capability-access';
import type { AuthorizedRestaurantId } from '@/lib/permissions/authorized-restaurant-id';
import type { PermissionKey } from '@/lib/permissions/registry';
import { premiumLoaderCheck } from '@/lib/premium/access';
import { RESERVATION_PREMIUM_KEY } from '@/lib/reservations/reservations-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { parseRestaurantTimeZone, type RestaurantTimeZone } from '@/lib/zoned-time';

type ReservationStaffContext =
  | {
      admin: SupabaseClient;
      restaurantId: AuthorizedRestaurantId;
      restaurantSlug: string;
      timeZone: RestaurantTimeZone;
      /** Stamped on status changes (`handled_by_*`). */
      handler: { userId: string; displayName: string };
    }
  | { error: string; status: number; premiumKey?: PremiumKey };

/**
 * Sole gate for every staff reservation API / page: capability → Pro `online_reservation`;
 * `requireWritable` (writes) also refuses a suspended store.
 */
export async function loadReservationStaffContext(
  restaurantId: string,
  permission: PermissionKey,
  options?: { requireWritable?: boolean },
): Promise<ReservationStaffContext> {
  const access = await getDashboardAccess(restaurantId);
  const loaded = dashboardAccessPrincipal(access);
  const gate = resolveDashboardCapabilityAccess(access, loaded?.capabilities ?? null, permission);
  if (!gate.ok) return { error: gate.error, status: gate.status };
  if (
    !loaded ||
    access.mode === 'unauthenticated' ||
    access.mode === 'forbidden' ||
    access.mode === 'access_error'
  ) {
    return { error: 'unauthorized', status: 401 };
  }
  if (options?.requireWritable && isRestaurantSuspended(access.restaurant.suspended_at)) {
    return { error: 'restaurant_suspended', status: 403 };
  }

  const premiumBlock = await premiumLoaderCheck(access.restaurant, RESERVATION_PREMIUM_KEY);
  if (premiumBlock) return premiumBlock;

  let admin: SupabaseClient;
  try {
    admin = createAdminClient();
  } catch {
    return { error: 'server_misconfigured', status: 503 };
  }

  const base = {
    admin,
    restaurantId: gate.restaurantId,
    restaurantSlug: access.restaurant.slug,
    timeZone: parseRestaurantTimeZone(access.restaurant.timezone),
  };

  if (loaded.principal.kind === 'owner') {
    const owner = await loadOwnerDashboardAuditActor(access.restaurant);
    if (!owner) return { error: 'unauthorized', status: 401 };
    return { ...base, handler: { userId: owner.userId, displayName: owner.actor.displayName } };
  }

  const actor = await loadStaffAuditActor(admin, {
    restaurantId: gate.restaurantId,
    userId: loaded.principal.userId,
    role: loaded.principal.staffRoleLabel || loaded.principal.presetKey || 'staff',
  });
  return { ...base, handler: { userId: loaded.principal.userId, displayName: actor.displayName } };
}
