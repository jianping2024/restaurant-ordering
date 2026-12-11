import 'server-only';
import type { AuthorizedRestaurantId } from '@/lib/permissions/authorized-restaurant-id';
import type { SupabaseClient } from '@supabase/supabase-js';

export type ClearRestaurantBusinessDataResult =
  | {
      ok: true;
      restaurantId: AuthorizedRestaurantId;
    }
  | {
      ok: false;
      error: 'clear_failed';
      detail?: string;
    };

/**
 * Sole owner pre-delivery wipe for one restaurant:
 * Calls `clear_restaurant_business_data` RPC to wipe Mesa runtime/test ordering rows
 * (sessions, orders, checkout, print/sync queues, analytics, logs, party groups).
 * Keeps menu, tables, staff, print setup, and store profile. Never touches Fiscal Agent invoices.
 */
export async function clearRestaurantBusinessData(params: {
  admin: SupabaseClient;
  restaurantId: AuthorizedRestaurantId;
}): Promise<ClearRestaurantBusinessDataResult> {
  const { admin, restaurantId } = params;

  try {
    const { error: rpcError } = await admin.rpc('clear_restaurant_business_data', {
      p_restaurant_id: restaurantId,
    });
    if (rpcError) {
      return { ok: false, error: 'clear_failed', detail: rpcError.message };
    }

    return { ok: true, restaurantId };
  } catch (e) {
    return {
      ok: false,
      error: 'clear_failed',
      detail: e instanceof Error ? e.message : String(e),
    };
  }
}
