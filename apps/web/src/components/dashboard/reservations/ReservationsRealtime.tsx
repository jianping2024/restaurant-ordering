'use client';

import type { SupabaseClient } from '@supabase/supabase-js';
import { useDebouncedPostgresRealtimeRefresh } from '@/lib/use-restaurant-realtime-refresh';

/** Isolated so ReservationsProvider does not statically import the Realtime transport. */
export function ReservationsRealtime(props: {
  supabase: SupabaseClient;
  restaurantId: string;
  enabled: boolean;
  onRefresh: () => void;
}) {
  useDebouncedPostgresRealtimeRefresh(
    props.supabase,
    `reservations-${props.restaurantId}`,
    props.enabled,
    [
      { table: 'reservations', filter: `restaurant_id=eq.${props.restaurantId}` },
      { table: 'reservation_tables', filter: `restaurant_id=eq.${props.restaurantId}` },
    ],
    props.onRefresh,
    800,
  );
  return null;
}
