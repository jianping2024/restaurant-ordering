import type { SupabaseClient } from '@supabase/supabase-js';
import { PERMANENT_ACTION_TYPES } from '@/lib/audit/types';
import { operationLogRetentionCutoffUtcIso } from '@/lib/operation-logs/date-range';
import { resolveOperationLogRetentionDays } from '@/lib/operation-logs/retention-days';
import { parseRestaurantTimeZone } from '@/lib/zoned-time';

/** Delete operation_logs rows past each restaurant's retention window (customer change log is permanent). */
export async function purgeExpiredOperationLogs(
  admin: SupabaseClient,
  now: Date = new Date(),
): Promise<{ deletedCount: number; error: string | null }> {
  const { data: restaurants, error: readError } = await admin
    .from('restaurants')
    .select('id, operation_log_retention_days, timezone');

  if (readError) {
    return { deletedCount: 0, error: readError.message };
  }

  let deletedCount = 0;
  for (const restaurant of restaurants ?? []) {
    const retentionDays = resolveOperationLogRetentionDays(restaurant.operation_log_retention_days);
    const cutoffUtc = operationLogRetentionCutoffUtcIso(
      parseRestaurantTimeZone(restaurant.timezone),
      now,
      retentionDays,
    );
    const { data, error } = await admin
      .from('operation_logs')
      .delete()
      .eq('restaurant_id', restaurant.id)
      .lt('created_at', cutoffUtc)
      .not('action_type', 'in', `(${PERMANENT_ACTION_TYPES.join(',')})`)
      .select('id');

    if (error) {
      return { deletedCount, error: error.message };
    }
    deletedCount += data?.length ?? 0;
  }

  return { deletedCount, error: null };
}
