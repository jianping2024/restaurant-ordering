'use client';

import type { SupabaseClient } from '@supabase/supabase-js';
import {
  KITCHEN_BOARD_REALTIME_TABLES,
  STAFF_BOARD_SIGNAL_DEBOUNCE_MS,
  useRestaurantRealtimeRefresh,
} from '@/lib/use-restaurant-realtime-refresh';

/** Isolated realtime subscription for kitchen screens (dynamic import from board). */
export function KitchenScreenRealtime(props: {
  supabase: SupabaseClient;
  restaurantId: string;
  screenId: string;
  onRefresh: () => void;
}) {
  useRestaurantRealtimeRefresh(
    props.supabase,
    props.restaurantId,
    `kitchen-screen-${props.screenId}`,
    true,
    props.onRefresh,
    STAFF_BOARD_SIGNAL_DEBOUNCE_MS,
    KITCHEN_BOARD_REALTIME_TABLES,
  );
  return null;
}
