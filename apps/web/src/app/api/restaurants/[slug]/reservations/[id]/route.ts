import { NextResponse } from 'next/server';
import { jsonForLoaderError } from '@/lib/premium/page-gate';
import { requireStoreRestaurantId } from '@/lib/restaurant-api-store';
import { parseReservationUpdateBody } from '@/lib/reservations/reservation-rules';
import { updateReservation } from '@/lib/reservations/reservations-server';
import { loadReservationStaffContext } from '@/lib/reservations/staff-context';
import { originFromAbsoluteHttpUrl } from '@/lib/site-origin';

export const runtime = 'nodejs';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Mark confirmed / declined / back to new, and/or set the merchant note. */
export async function PATCH(req: Request, { params }: { params: { slug: string; id: string } }) {
  const storeId = await requireStoreRestaurantId(params.slug);
  if (storeId instanceof NextResponse) return storeId;
  const ctx = await loadReservationStaffContext(storeId, 'dashboard.reservations.view', {
    requireWritable: true,
  });
  if ('error' in ctx) return jsonForLoaderError(ctx);

  const reservationId = params.id;
  if (!UUID_RE.test(reservationId)) {
    return NextResponse.json({ error: 'reservation_not_found' }, { status: 404 });
  }
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid_json' }, { status: 400 });
  }
  const update = parseReservationUpdateBody(body);
  if (!update) return NextResponse.json({ error: 'invalid_reservation_update' }, { status: 400 });

  const result = await updateReservation(
    ctx.admin,
    ctx.restaurantId,
    reservationId,
    update,
    ctx.handler,
    originFromAbsoluteHttpUrl(process.env.MESA_STORE_PUBLIC_ORIGIN || process.env.NEXT_PUBLIC_BASE_URL),
  );
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ reservation: result.reservation });
}
