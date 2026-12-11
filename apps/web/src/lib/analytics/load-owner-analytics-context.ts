import 'server-only';
import type { AuthorizedRestaurantId } from '@/lib/permissions/authorized-restaurant-id';

import { cache } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createAdminClient } from '@/lib/supabase/admin';
import { getDashboardAccess } from '@/lib/dashboard-access-cached';
import { dashboardAccessPrincipal } from '@/lib/dashboard-access';
import { resolveDashboardCapabilityAccess } from '@/lib/dashboard-capability-access';
import { premiumLoaderCheck } from '@/lib/premium/access';
import { NAV_PERMISSION } from '@/lib/permissions/registry';
import { parseRestaurantTimeZone, type RestaurantTimeZone } from '@/lib/zoned-time';

export type OwnerAnalyticsContext =
  | {
      admin: SupabaseClient;
      restaurantId: AuthorizedRestaurantId;
      timeZone: RestaurantTimeZone;
      userId: string;
    }
  | { error: string; status: number; message?: string; premiumKey?: import('@mesa/shared').PremiumKey };

export async function loadOwnerAnalyticsContext(
  restaurantId: string,
): Promise<OwnerAnalyticsContext> {
  const access = await getDashboardAccess(restaurantId);
  const loaded = dashboardAccessPrincipal(access);
  const gate = resolveDashboardCapabilityAccess(
    access,
    loaded?.capabilities ?? null,
    NAV_PERMISSION.valueAnalytics,
  );
  if (!gate.ok) {
    return { error: gate.error, status: gate.status };
  }
  if (!loaded) {
    return { error: 'unauthorized', status: 401 };
  }
  if (access.mode !== 'owner' && access.mode !== 'staff') {
    return { error: 'unauthorized', status: 401 };
  }
  const premiumBlock = await premiumLoaderCheck(access.restaurant, 'value_analytics');
  if (premiumBlock) return premiumBlock;

  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return { error: 'server_misconfigured', status: 503 };
  }

  return {
    admin,
    restaurantId: gate.restaurantId,
    timeZone: parseRestaurantTimeZone(access.restaurant.timezone),
    userId: loaded.principal.userId,
  };
}

/** Per-request dedup when dashboard layout and value-analytics page load together. */
export const getOwnerAnalyticsContext = cache(loadOwnerAnalyticsContext);
