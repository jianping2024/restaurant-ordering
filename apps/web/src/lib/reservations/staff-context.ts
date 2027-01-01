import 'server-only';

import type { PermissionKey } from '@/lib/permissions/registry';
import { RESERVATION_PREMIUM_KEY } from '@/lib/reservations/reservations-server';
import { loadStoreStaffContext, type StoreStaffContext } from '@/lib/store-staff-context';

/** Staff reservation API / page gate: the store staff gate bound to Pro `online_reservation`. */
export function loadReservationStaffContext(
  restaurantId: string,
  permission: PermissionKey,
  options?: { requireWritable?: boolean },
): Promise<StoreStaffContext> {
  return loadStoreStaffContext(restaurantId, permission, {
    ...options,
    premiumKey: RESERVATION_PREMIUM_KEY,
  });
}
