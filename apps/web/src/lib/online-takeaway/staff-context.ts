import 'server-only';

import { isRestaurantFeatureEnabled } from '@mesa/shared';
import { mayFiscalBillQueue } from '@/lib/bill-sync-permission';
import { ONLINE_TAKEAWAY_PREMIUM_KEY } from '@/lib/online-takeaway/online-takeaway-server';
import { can } from '@/lib/permissions/can';
import type { PermissionKey } from '@/lib/permissions/registry';
import { loadRestaurantRefBySlug } from '@/lib/staff-gate-db';
import { loadStoreStaffContext, type StoreStaffContext } from '@/lib/store-staff-context';
import { createAdminClient } from '@/lib/supabase/admin';

type OnlineTakeawayStaffContext =
  | (Extract<StoreStaffContext, { admin: unknown }> & {
      canCheckout: boolean;
      canPrintInvoice: boolean;
    })
  | Extract<StoreStaffContext, { error: string }>;

/** Staff online-takeaway API gate: slug → store staff gate bound to Pro `online_takeaway`. */
export async function loadOnlineTakeawayStaffContext(
  restaurantSlug: string,
  permission: PermissionKey,
  options?: { requireWritable?: boolean },
): Promise<OnlineTakeawayStaffContext> {
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return { error: 'server_misconfigured', status: 503 };
  }
  const restaurant = await loadRestaurantRefBySlug(admin, restaurantSlug.trim());
  if (!restaurant) return { error: 'restaurant_not_found', status: 404 };

  const [ctx, flagsRes] = await Promise.all([
    loadStoreStaffContext(restaurant.id, permission, {
      ...options,
      premiumKey: ONLINE_TAKEAWAY_PREMIUM_KEY,
    }),
    admin.from('restaurants').select('feature_flags').eq('id', restaurant.id).maybeSingle(),
  ]);
  if ('error' in ctx) return ctx;
  const billSyncEnabled = isRestaurantFeatureEnabled(
    flagsRes.data?.feature_flags,
    'bill_sync_to_fiscal',
  );
  return {
    ...ctx,
    canCheckout: can(ctx.capabilities, 'tables.checkout_close'),
    canPrintInvoice: billSyncEnabled && mayFiscalBillQueue(ctx.capabilities),
  };
}
