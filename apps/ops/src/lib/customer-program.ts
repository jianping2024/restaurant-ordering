import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Ops master switch `restaurants.customer_program_enabled`. Always its own read — never part of
 * the licensing / detail selects — so a failure here cannot block a store's claim or check-in.
 * `null` = could not be read; callers send nothing and the store keeps its value.
 */
export async function loadCustomerProgramEnabled(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<boolean | null> {
  const { data, error } = await admin
    .from('restaurants')
    .select('customer_program_enabled')
    .eq('id', restaurantId)
    .maybeSingle();
  if (error || typeof data?.customer_program_enabled !== 'boolean') {
    console.error('[customer-program] switch read failed:', error?.message ?? 'no row');
    return null;
  }
  return data.customer_program_enabled;
}
