import type { SupabaseClient } from '@supabase/supabase-js';

/**
 * Sole answer to「这一餐包括哪些 table session」: the current one first, then every session merged
 * into it, also through another merge (A into B, then B into C).
 */
export async function loadMealSessionIds(
  admin: SupabaseClient,
  restaurantId: string,
  sessionId: string,
): Promise<[string, ...string[]]> {
  const ids: [string, ...string[]] = [sessionId];
  let targets = [sessionId];
  while (targets.length > 0) {
    const { data, error } = await admin
      .from('table_sessions')
      .select('id')
      .eq('restaurant_id', restaurantId)
      .in('merge_into_session_id', targets)
      .order('opened_at', { ascending: true });
    if (error) throw new Error(error.message);
    targets = (data ?? []).map((row) => row.id as string).filter((id) => !ids.includes(id));
    ids.push(...targets);
  }
  return ids;
}
