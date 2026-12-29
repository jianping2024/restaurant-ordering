import 'server-only';

import type { SupabaseClient } from '@supabase/supabase-js';
import { isRestaurantSuspended, type PremiumKey } from '@mesa/shared';
import { loadOwnerDashboardAuditActor } from '@/lib/audit/load-owner-dashboard-actor';
import { loadStaffAuditActor } from '@/lib/audit/resolve-actor';
import { dashboardAccessPrincipal } from '@/lib/dashboard-access';
import { getDashboardAccess } from '@/lib/dashboard-access-cached';
import { resolveDashboardCapabilityAccess } from '@/lib/dashboard-capability-access';
import { can } from '@/lib/permissions/can';
import type { AuthorizedRestaurantId } from '@/lib/permissions/authorized-restaurant-id';
import type { PermissionKey } from '@/lib/permissions/registry';
import { premiumLoaderCheck } from '@/lib/premium/access';
import { ONLINE_TAKEAWAY_PREMIUM_KEY } from '@/lib/online-takeaway/online-takeaway-server';
import { createAdminClient } from '@/lib/supabase/admin';
import { parseRestaurantTimeZone, type RestaurantTimeZone } from '@/lib/zoned-time';

type OnlineTakeawayStaffContext =
  | {
      admin: SupabaseClient;
      restaurantId: AuthorizedRestaurantId;
      restaurantSlug: string;
      timeZone: RestaurantTimeZone;
      canCheckout: boolean;
      handler: { userId: string; displayName: string };
    }
  | { error: string; status: number; premiumKey?: PremiumKey };

export async function loadOnlineTakeawayStaffContext(
  restaurantSlug: string,
  permission: PermissionKey,
  options?: { requireWritable?: boolean },
): Promise<OnlineTakeawayStaffContext> {
  let admin: SupabaseClient;
  try {
    admin = createAdminClient();
  } catch {
    return { error: 'server_misconfigured', status: 503 };
  }

  const slug = restaurantSlug.trim();
  if (!slug) return { error: 'restaurant_not_found', status: 404 };

  const { data: restaurantRow, error: lookupError } = await admin
    .from('restaurants')
    .select('id')
    .eq('slug', slug)
    .maybeSingle();
  if (lookupError || !restaurantRow?.id) {
    return { error: 'restaurant_not_found', status: 404 };
  }

  const access = await getDashboardAccess(restaurantRow.id as string);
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

  const premiumBlock = await premiumLoaderCheck(access.restaurant, ONLINE_TAKEAWAY_PREMIUM_KEY);
  if (premiumBlock) return premiumBlock;

  const base = {
    admin,
    restaurantId: gate.restaurantId,
    restaurantSlug: access.restaurant.slug,
    timeZone: parseRestaurantTimeZone(access.restaurant.timezone),
    canCheckout: can(loaded.capabilities, 'tables.checkout_close'),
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
  return {
    ...base,
    handler: {
      userId: loaded.principal.userId,
      displayName: actor.displayName,
    },
  };
}
