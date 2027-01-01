'use client';

import type { SupabaseClient } from '@supabase/supabase-js';
import { useDebouncedPostgresRealtimeRefresh } from '@/lib/use-restaurant-realtime-refresh';

/**
 * Route-scoped table-assignment Realtime listener for `/reservations`.
 * The `reservations` table itself is subscribed once globally by `DashboardQueueBadgesProvider`.
 */
export function ReservationsRealtime(props: {
  supabase: SupabaseClient;
  restaurantId: string;
  enabled: boolean;
  onRefresh: () => void;
}) {
  useDebouncedPostgresRealtimeRefresh(
    props.supabase,
    `reservation-tables-${props.restaurantId}`,
    props.enabled,
    [{ table: 'reservation_tables', filter: `restaurant_id=eq.${props.restaurantId}` }],
    props.onRefresh,
    800,
  );
  return null;
}
