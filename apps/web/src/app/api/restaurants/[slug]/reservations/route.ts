import { NextResponse } from 'next/server';
import { jsonForLoaderError } from '@/lib/premium/page-gate';
import { requireStoreRestaurantId } from '@/lib/restaurant-api-store';
import { listUpcomingReservations, loadReservationStore } from '@/lib/reservations/reservations-server';
import { loadReservationStaffContext } from '@/lib/reservations/staff-context';

export const runtime = 'nodejs';

/** Upcoming reservations + online pause state — the dashboard provider's one read model. */
export async function GET(_req: Request, { params }: { params: { slug: string } }) {
  const storeId = await requireStoreRestaurantId(params.slug);
  if (storeId instanceof NextResponse) return storeId;
  const ctx = await loadReservationStaffContext(storeId, 'dashboard.reservations.view');
  if ('error' in ctx) return jsonForLoaderError(ctx);

  const [list, store] = await Promise.all([
    listUpcomingReservations(ctx.admin, ctx.restaurantId, ctx.timeZone),
    loadReservationStore(ctx.admin, ctx.restaurantId),
  ]);
  if (!list.ok || !store) {
    return NextResponse.json({ error: 'reservations_load_failed' }, { status: 500 });
  }
  return NextResponse.json({
    today: list.today,
    online_paused: store.onlinePaused,
    reservations: list.reservations,
    tables: list.tables,
    is_buffet_store: store.isBuffetStore,
    default_duration_minutes: store.settings.defaultDurationMinutes,
    buffet_time_slots: store.buffetTimeSlots,
    hours: store.hours,
  });
}
