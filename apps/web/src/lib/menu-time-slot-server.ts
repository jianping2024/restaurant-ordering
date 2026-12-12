import type { SupabaseClient } from '@supabase/supabase-js';
import {
  effectiveBlockedAvailabilityForItem,
  isMenuItemServedInAvailability,
  resolveSessionMenuAvailabilityContext,
  type MenuBlockedAvailabilityEntry,
  type MenuCalendarConfig,
  type MenuItemBuffetAvailabilityMap,
  type MenuTimeSlot,
} from '@/lib/menu-time-slot';
import { loadRestaurantTimeZone } from '@/lib/restaurant-timezone-server';

/** Sole read of a restaurant's slot windows for the menu (catalog + order write gate). */
export async function loadMenuTimeSlots(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<MenuTimeSlot[]> {
  const { data, error } = await admin
    .from('buffet_time_slots')
    .select('id, name, start_time, end_time, weekdays, sort_order')
    .eq('restaurant_id', restaurantId)
    .order('sort_order');
  if (error) throw new Error('buffet_time_slots_query_failed');
  return (data || []) as MenuTimeSlot[];
}

/** Sole read of a restaurant's calendar config (`buffet_friday_weekend_from` + `buffet_calendar_overrides`). */
export async function loadMenuCalendarConfig(
  admin: SupabaseClient,
  restaurantId: string,
): Promise<MenuCalendarConfig> {
  const [{ data: restaurant, error: restErr }, { data: overrides, error: ovErr }] = await Promise.all([
    admin
      .from('restaurants')
      .select('buffet_friday_weekend_from')
      .eq('id', restaurantId)
      .maybeSingle(),
    admin
      .from('buffet_calendar_overrides')
      .select('on_date, kind')
      .eq('restaurant_id', restaurantId),
  ]);
  if (restErr) throw new Error('restaurant_calendar_query_failed');
  if (ovErr) throw new Error('buffet_calendar_overrides_query_failed');
  return {
    fridayWeekendFrom: (restaurant as { buffet_friday_weekend_from?: string | null } | null)
      ?.buffet_friday_weekend_from ?? null,
    overrides: ((overrides || []) as Array<{ on_date: string; kind: 'holiday' | 'special' }>),
  };
}

/**
 * Write gate: every dish must be served in the slot & calendar kind of the session it is ordered into.
 * Skips slot/calendar reads when no dish has any effective blocked availability.
 */
export async function menuItemsServedInSession(params: {
  admin: SupabaseClient;
  restaurantId: string;
  sessionOpenedAt: string | null | undefined;
  orderingChannel?: 'dine_in' | 'takeaway';
  buffetId?: string | null;
  buffetAvailability?: MenuItemBuffetAvailabilityMap;
  items: ReadonlyArray<{ id: string; blocked_availability?: MenuBlockedAvailabilityEntry[] }>;
}): Promise<boolean> {
  const anyRestricted = params.items.some(
    (item) =>
      effectiveBlockedAvailabilityForItem({
        item,
        orderingChannel: params.orderingChannel,
        buffetId: params.buffetId,
        buffetAvailability: params.buffetAvailability,
      }).length > 0,
  );
  if (!anyRestricted) return true;

  const [slots, timeZone, calendar] = await Promise.all([
    loadMenuTimeSlots(params.admin, params.restaurantId),
    loadRestaurantTimeZone(params.admin, params.restaurantId),
    loadMenuCalendarConfig(params.admin, params.restaurantId),
  ]);
  const availability = resolveSessionMenuAvailabilityContext(
    slots,
    params.sessionOpenedAt,
    new Date(),
    timeZone,
    calendar,
  );
  return params.items.every((item) =>
    isMenuItemServedInAvailability({
      item,
      availability,
      orderingChannel: params.orderingChannel,
      buffetId: params.buffetId,
      buffetAvailability: params.buffetAvailability,
    }),
  );
}
