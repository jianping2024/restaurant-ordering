import type { SupabaseClient } from '@supabase/supabase-js';
import { sanitizePremiumKeyGrants, type PremiumKey } from './premium-tier';

/**
 * Sole read of a restaurant's Pro feature grant keys (sanitized).
 * Platform check-in / claim and Ops panels use this — never a parallel select shape.
 */
export async function loadRestaurantProFeatureGrantKeys(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<PremiumKey[]> {
  const { data, error } = await admin
    .from('restaurant_pro_feature_grants')
    .select('feature_key')
    .eq('restaurant_id', restaurantId);
  if (error) throw new Error(error.message);
  return sanitizePremiumKeyGrants((data ?? []).map((row) => row.feature_key));
}

/**
 * Sole write for restaurant_pro_feature_grants: replace the full set in one transaction; an actual
 * change also bumps the menu catalog. Ops panel, create/register seed, and on-prem sync all call this.
 */
export async function replaceRestaurantProFeatureGrants(
  admin: SupabaseClient,
  restaurantId: string,
  rawFeatureKeys: unknown,
): Promise<
  | { ok: true; featureKeys: PremiumKey[] }
  | { ok: false; error: string; status: number; detail?: string }
> {
  const featureKeys = sanitizePremiumKeyGrants(rawFeatureKeys);
  const { error } = await admin.rpc('replace_restaurant_pro_feature_grants', {
    p_restaurant_id: restaurantId,
    p_feature_keys: featureKeys,
  });
  if (error) return { ok: false, error: 'update_failed', status: 500, detail: error.message };
  return { ok: true, featureKeys };
}
