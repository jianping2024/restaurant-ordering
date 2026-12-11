import type { AuthorizedRestaurantId } from '@/lib/permissions/authorized-restaurant-id';
import { isRestaurantSuspended } from '@mesa/shared';
import type { DashboardAccessResult } from '@/lib/dashboard-access';
import {
  resolveDashboardCapabilityAccess,
} from '@/lib/dashboard-capability-access';
import type { Capabilities } from '@/lib/permissions/can';
import type { PermissionKey } from '@/lib/permissions/registry';
import { parseRestaurantTimeZone, type RestaurantTimeZone } from '@/lib/zoned-time';

/**
 * Operational dashboard restaurant scope — capability gate only (no access.mode whitelist).
 * Reuses resolveDashboardCapabilityAccess; adds optional suspend check for writes.
 */
export function resolveDashboardOperationalContext(
  access: DashboardAccessResult,
  capabilities: Capabilities | null,
  permission: PermissionKey,
  options?: { requireWritable?: boolean },
): { restaurantId: AuthorizedRestaurantId; timeZone: RestaurantTimeZone } | { error: string; status: number } {
  const gate = resolveDashboardCapabilityAccess(access, capabilities, permission);
  if (!gate.ok) {
    return { error: gate.error, status: gate.status };
  }

  if (
    options?.requireWritable &&
    access.mode !== 'unauthenticated' &&
    access.mode !== 'forbidden' &&
    access.mode !== 'access_error' &&
    isRestaurantSuspended(
      'suspended_at' in access.restaurant ? access.restaurant.suspended_at : null,
    )
  ) {
    return { error: 'restaurant_suspended', status: 403 };
  }

  return {
    restaurantId: gate.restaurantId,
    timeZone: parseRestaurantTimeZone(
      'restaurant' in access ? access.restaurant.timezone : undefined,
    ),
  };
}
