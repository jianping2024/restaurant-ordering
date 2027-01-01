import { NextResponse } from 'next/server';
import { parseListPageParams } from '@/lib/paginate-list';
import { jsonForLoaderError } from '@/lib/premium/page-gate';
import { listPastReservations } from '@/lib/reservations/reservations-server';
import { loadReservationStaffContext } from '@/lib/reservations/staff-context';
import { requireStoreRestaurantId } from '@/lib/restaurant-api-store';

export const runtime = 'nodejs';

/** Bookings of past days — 「过去的订座」 tab. */
export async function GET(req: Request, { params }: { params: { slug: string } }) {
  const storeId = await requireStoreRestaurantId(params.slug);
  if (storeId instanceof NextResponse) return storeId;
  const ctx = await loadReservationStaffContext(storeId, 'dashboard.reservations.view');
  if ('error' in ctx) return jsonForLoaderError(ctx);
  const result = await listPastReservations(
    ctx.admin,
    ctx.restaurantId,
    ctx.timeZone,
    parseListPageParams(new URL(req.url).searchParams),
  );
  if (!result) return NextResponse.json({ error: 'reservations_load_failed' }, { status: 500 });
  return NextResponse.json(result);
}
