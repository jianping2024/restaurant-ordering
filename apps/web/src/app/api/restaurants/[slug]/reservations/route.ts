import { NextResponse } from 'next/server';
import { jsonForLoaderError } from '@/lib/premium/page-gate';
import { requireStoreRestaurantId } from '@/lib/restaurant-api-store';
import { parseStaffReservationCreateBody } from '@/lib/reservations/reservation-rules';
import {
  createStaffReservation,
  listUpcomingReservations,
  loadReservationStore,
} from '@/lib/reservations/reservations-server';
import { loadReservationStaffContext } from '@/lib/reservations/staff-context';
import { originFromAbsoluteHttpUrl } from '@/lib/site-origin';
import { calendarDateInTimezone } from '@/lib/zoned-time';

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

/** Manual staff reservation creation (phone / walk-in), created directly as `confirmed`. */
export async function POST(req: Request, { params }: { params: { slug: string } }) {
  const storeId = await requireStoreRestaurantId(params.slug);
  if (storeId instanceof NextResponse) return storeId;
  const ctx = await loadReservationStaffContext(storeId, 'dashboard.reservations.view', {
    requireWritable: true,
  });
  if ('error' in ctx) return jsonForLoaderError(ctx);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
  const today = calendarDateInTimezone(new Date(), ctx.timeZone);
  const parsed = parseStaffReservationCreateBody(body, today);
  if (!parsed.ok) {
    return NextResponse.json(
      { error: 'invalid_reservation_input', field: parsed.field },
      { status: 400 },
    );
  }

  const result = await createStaffReservation(
    ctx.admin,
    ctx.restaurantId,
    parsed.input,
    ctx.handler,
    originFromAbsoluteHttpUrl(process.env.MESA_STORE_PUBLIC_ORIGIN || process.env.NEXT_PUBLIC_BASE_URL),
  );
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  return NextResponse.json(
    {
      reservation: result.reservation,
      ...(result.duplicate ? { duplicate: true } : {}),
      ...(result.tableError ? { table_error: result.tableError } : {}),
    },
    { status: result.duplicate ? 200 : 201 },
  );
}
