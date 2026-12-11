import type { SupabaseClient } from '@supabase/supabase-js';
import { parseRestaurantTimeZone, type RestaurantTimeZone } from '@/lib/zoned-time';

/** Sole server read of `restaurants.timezone` for callers that only hold a restaurant id. */
export async function loadRestaurantTimeZone(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<RestaurantTimeZone> {
  const { data, error } = await admin
    .from('restaurants')
    .select('timezone')
    .eq('id', restaurantId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return parseRestaurantTimeZone(data?.timezone);
}
